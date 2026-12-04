const express = require('express');
const auth = require('../middleware/auth');
const Activity = require('../models/Activity');
const { sanitizeTenantBody } = require('../utils/crmAutomation');

const router = express.Router();

router.post('/', auth, async (req, res) => {
  try {
    const cleanBody = sanitizeTenantBody(req.body);
    const activity = new Activity({
      ...cleanBody,
      organizationId: req.organizationId || null,
      performedBy: req.user ? req.user.id : null
    });
    await activity.save();
    res.json(activity);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;
