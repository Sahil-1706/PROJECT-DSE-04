const nodemailer = require('nodemailer');

function hasSmtpConfig() {
    return Boolean(
        process.env.SMTP_HOST &&
        process.env.SMTP_PORT &&
        process.env.SMTP_USER &&
        process.env.SMTP_PASS
    );
}

async function createTransport() {
    if (hasSmtpConfig()) {
        return {
            transport: nodemailer.createTransport({
                host: process.env.SMTP_HOST,
                port: Number(process.env.SMTP_PORT),
                secure: String(process.env.SMTP_SECURE || 'false') === 'true',
                auth: {
                    user: process.env.SMTP_USER,
                    pass: process.env.SMTP_PASS,
                },
            }),
            devMode: false,
        };
    }

    if (process.env.NODE_ENV === 'production') {
        const error = new Error('Email transport is not configured');
        error.statusCode = 503;
        throw error;
    }

    return {
        transport: nodemailer.createTransport({
            jsonTransport: true,
        }),
        devMode: true,
    };
}

function fromAddress() {
    return process.env.MAIL_FROM || process.env.SMTP_USER || 'Mate.ai <no-reply@mate.ai>';
}

function escapeHtml(value) {
    return String(value || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function stripHeaderControls(value) {
    return String(value || '').replace(/[\r\n]+/g, ' ').trim();
}

async function sendPasswordResetEmail({ to, resetUrl, firstName }) {
    const { transport, devMode } = await createTransport();
    const safeFirstName = escapeHtml(firstName);
    const safeResetUrl = escapeHtml(resetUrl);

    const info = await transport.sendMail({
        from: fromAddress(),
        to,
        subject: 'Reset your Mate.ai password',
        text: `Hi ${firstName},\n\nWe received a request to reset your Mate.ai password.\n\nOpen this secure link to choose a new password:\n${resetUrl}\n\nThis link expires in 30 minutes. If you did not request this, you can safely ignore this email.`,
        html: `
          <div style="font-family:Arial,sans-serif;line-height:1.6;color:#111827;max-width:560px;margin:0 auto;padding:24px">
            <h2 style="margin:0 0 16px">Reset your Mate.ai password</h2>
            <p>Hi ${safeFirstName},</p>
            <p>We received a request to reset your Mate.ai password.</p>
            <p>Click the button below to choose a new password. This secure link expires in 30 minutes.</p>
            <p style="margin:24px 0">
              <a
                href="${safeResetUrl}"
                style="display:inline-block;padding:12px 20px;background:#111827;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600"
              >
                Reset Password
              </a>
            </p>
            <p style="font-size:14px;color:#4b5563;word-break:break-word">
              If the button does not work, copy and paste this link into your browser:<br />
              <a href="${safeResetUrl}">${safeResetUrl}</a>
            </p>
            <p style="font-size:14px;color:#4b5563">
              If you did not request this, you can safely ignore this email.
            </p>
          </div>
        `,
    });

    return {
        messageId: info.messageId,
        previewUrl: nodemailer.getTestMessageUrl?.(info) || '',
        devModeResetUrl: devMode ? resetUrl : '',
    };
}

async function sendContactNotification({ contactEmail, name, subject, message }) {
    const { transport, devMode } = await createTransport();
    const recipient = process.env.CONTACT_RECEIVER_EMAIL || process.env.MAIL_FROM || process.env.SMTP_USER;
    const safeContactEmail = stripHeaderControls(contactEmail);
    const safeSubject = stripHeaderControls(subject);
    const safeNameHtml = escapeHtml(name);
    const safeEmailHtml = escapeHtml(safeContactEmail);
    const safeSubjectHtml = escapeHtml(safeSubject);
    const safeMessageHtml = escapeHtml(message).replace(/\n/g, '<br />');

    if (!recipient) {
        if (process.env.NODE_ENV === 'production') {
            const error = new Error('Contact receiver email is not configured');
            error.statusCode = 503;
            throw error;
        }

        return { devMode: true };
    }

    const info = await transport.sendMail({
        from: fromAddress(),
        to: recipient,
        replyTo: safeContactEmail,
        subject: `[Mate.ai Contact] ${safeSubject}`,
        text: `Name: ${name}\nEmail: ${safeContactEmail}\nSubject: ${safeSubject}\n\n${message}`,
        html: `
          <div style="font-family:Arial,sans-serif;line-height:1.6;color:#111827">
            <h2>New Mate.ai contact form submission</h2>
            <p><strong>Name:</strong> ${safeNameHtml}</p>
            <p><strong>Email:</strong> ${safeEmailHtml}</p>
            <p><strong>Subject:</strong> ${safeSubjectHtml}</p>
            <p>${safeMessageHtml}</p>
          </div>
        `,
    });

    return {
        messageId: info.messageId,
        previewUrl: nodemailer.getTestMessageUrl?.(info) || '',
        devMode,
    };
}

module.exports = {
    sendContactNotification,
    sendPasswordResetEmail,
};
