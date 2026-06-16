const chatModel = require('../models/chat.model');
const messageModel = require('../models/message.model');
const aiService = require('../services/ai.service');
const mongoose = require('mongoose');

const FALLBACK_REPLY = "Sorry, something went wrong. Please try again.";
const MAX_AI_HISTORY_MESSAGES = 20;

function ensureDatabaseReady(res) {
    if (mongoose.connection.readyState === 1) return true;

    res.status(503).json({
        success: false,
        message: 'Database connection not ready'
    });
    return false;
}

function buildOwnedChatQuery(chatId, userId) {
    const ownershipFilter = {
        $or: [{ user: userId }, { userId }]
    };

    if (!chatId) return ownershipFilter;

    return { _id: chatId, ...ownershipFilter };
}

function serializeChat(chat) {
    return {
        _id: chat._id,
        title: chat.title,
        lastActivity: chat.lastActivity,
        user: chat.user,
        userId: chat.userId || chat.user
    };
}

function isValidObjectId(value) {
    return mongoose.Types.ObjectId.isValid(value);
}

async function findOwnedChat(chatId, userId) {
    if (!isValidObjectId(chatId)) {
        return null;
    }

    return chatModel.findOne(buildOwnedChatQuery(chatId, userId));
}

async function generateAndSaveReply(chat, userId) {
    const conversation = await messageModel
        .find({ chat: chat._id })
        .sort({ createdAt: 1 })
        .limit(MAX_AI_HISTORY_MESSAGES);

    const reply = await aiService.generateResponse(conversation);

    if (!reply?.trim()) {
        throw new Error("Empty AI reply");
    }

    await messageModel.create({
        user: userId,
        chat: chat._id,
        content: reply,
        role: "model"
    });

    chat.lastActivity = new Date();
    await chat.save();

    return reply;
}

/* CREATE CHAT */
async function createChat(req, res) {
    try {
        if (!ensureDatabaseReady(res)) return;

        const { title } = req.body;

        if (!title?.trim()) {
            return res.status(400).json({ success: false });
        }

        const chat = await chatModel.create({
            user: req.user._id,
            userId: req.user._id,
            title: title.trim()
        });

        res.json({ success: true, chat: serializeChat(chat) });

    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false });
    }
}

/* GET CHATS */
async function getChats(req, res) {
    try {
        if (!ensureDatabaseReady(res)) return;

        const chats = await chatModel
            .find(buildOwnedChatQuery(null, req.user._id))
            .sort({ lastActivity: -1 });

        res.json({ success: true, chats });

    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false });
    }
}

/* GET MESSAGES */
async function getMessages(req, res) {
    try {
        if (!ensureDatabaseReady(res)) return;

        const chat = await findOwnedChat(req.params.id, req.user._id);

        if (!chat) {
            return res.status(404).json({ success: false, message: 'Chat not found' });
        }

        const messages = await messageModel
            .find({ chat: chat._id })
            .sort({ createdAt: 1 });

        res.json({ success: true, messages });

    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false });
    }
}

/* SEND MESSAGE (SAFE AI HANDLING) */
async function sendMessage(req, res) {
    try {
        if (!ensureDatabaseReady(res)) return;

        const { message, chatId } = req.body;

        if (!message?.trim() || !chatId) {
            return res.status(400).json({ success: false });
        }

        const chat = await findOwnedChat(chatId, req.user._id);

        if (!chat) {
            return res.status(404).json({ success: false, message: 'Chat not found' });
        }

        await messageModel.create({
            user: req.user._id,
            chat: chatId,
            content: message.trim(),
            role: "user"
        });

        let reply;

        try {
            reply = await generateAndSaveReply(chat, req.user._id);
        } catch (err) {
            console.error("AI ERROR:", err);
            return res.status(502).json({
                success: false,
                message: 'AI response failed. Please try again.'
            });
        }

        res.json({ success: true, reply, chat: serializeChat(chat) });

    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false });
    }
}

/* UPDATE USER MESSAGE AND REGENERATE RESPONSE */
async function updateMessage(req, res) {
    try {
        if (!ensureDatabaseReady(res)) return;

        const { content } = req.body;

        if (!content?.trim()) {
            return res.status(400).json({
                success: false,
                message: 'Message content is required'
            });
        }

        if (!isValidObjectId(req.params.id)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid message id'
            });
        }

        const message = await messageModel.findOne({
            _id: req.params.id,
            user: req.user._id,
            role: "user"
        });

        if (!message) {
            return res.status(404).json({
                success: false,
                message: 'Message not found'
            });
        }

        const chat = await findOwnedChat(message.chat, req.user._id);

        if (!chat) {
            return res.status(404).json({
                success: false,
                message: 'Chat not found'
            });
        }

        await messageModel.deleteMany({
            chat: chat._id,
            createdAt: { $gt: message.createdAt }
        });

        message.content = content.trim();
        await message.save();

        let reply;

        try {
            reply = await generateAndSaveReply(chat, req.user._id);
        } catch (err) {
            console.error("AI ERROR:", err);
            return res.status(502).json({
                success: false,
                message: 'AI response failed. Please try again.'
            });
        }

        res.json({ success: true, reply, chat: serializeChat(chat) });
    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false });
    }
}

/* DELETE CHAT */
async function deleteChat(req, res) {
    try {
        if (!ensureDatabaseReady(res)) return;

        const chat = await findOwnedChat(req.params.id, req.user._id);

        if (!chat) {
            return res.status(404).json({ success: false, message: 'Chat not found' });
        }

        await messageModel.deleteMany({ chat: chat._id });
        await chatModel.deleteOne({ _id: chat._id });

        res.json({ success: true });

    } catch (err) {
        console.error(err);
        res.status(500).json({ success: false });
    }
}

module.exports = {
    createChat,
    getChats,
    getMessages,
    sendMessage,
    updateMessage,
    deleteChat
};
