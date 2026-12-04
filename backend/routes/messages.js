const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const Message = require('../models/Message');
const User = require('../models/User');
const { scopeToOrg, assertSameTenant } = require('../utils/crmAutomation');

// @route   GET api/messages/users
// @desc    Get all users (potential contacts)
// @access  Private
router.get('/users', auth, async (req, res) => {
  try {
    // Return all users in same organization except the current one
    const users = await User.find(scopeToOrg(req, { _id: { $ne: req.user.id } }))
      .select('name email')
      .sort({ name: 1 });
    res.json(users);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

// @route   GET api/messages/:userId
// @desc    Get conversation with a specific user
// @access  Private
router.get('/:userId', auth, async (req, res) => {
  try {
    const messages = await Message.find(scopeToOrg(req, {
      $or: [
        { sender: req.user.id, recipient: req.params.userId },
        { sender: req.params.userId, recipient: req.user.id },
      ],
    }))
      .sort({ createdAt: 1 }); // Oldest first

    res.json(messages);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

// @route   POST api/messages
// @desc    Send a message
// @access  Private
router.post('/', auth, async (req, res) => {
  const { recipient, content } = req.body;

  try {
    await assertSameTenant(req, User, recipient, 'Recipient');
    const newMessage = new Message({
      organizationId: req.organizationId || null,
      sender: req.user.id,
      recipient,
      content,
    });

    const message = await newMessage.save();
    res.json(message);
  } catch (err) {
    console.error(err.message);
    if (err.status) return res.status(err.status).json({ msg: err.message });
    res.status(500).send('Server Error');
  }
});

module.exports = router;
