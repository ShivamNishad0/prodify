const express = require('express');
const auth = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/roleAuth');
const CustomField = require('../models/CustomField');
const { scopeToOrg, recordAudit } = require('../utils/crmAutomation');

const router = express.Router();

// Get custom fields (optionally filtered by ?entity=Lead)
router.get('/', auth, async (req, res) => {
  try {
    const query = scopeToOrg(req, {});
    if (req.query.entity) query.entity = req.query.entity;
    const fields = await CustomField.find(query).sort({ createdAt: 1 });
    res.json(fields);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Create custom field
router.post('/', [auth, authorizeRoles('admin', 'CEO', 'Manager')], async (req, res) => {
  try {
    const { entity, name, fieldType, options, required } = req.body;
    if (!entity || !name) return res.status(400).json({ msg: 'entity and name are required' });

    const key = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/(^_|_$)/g, '');
    const field = await CustomField.create({
      organizationId: req.organizationId || null,
      entity,
      name,
      key,
      fieldType: fieldType || 'text',
      options: Array.isArray(options) ? options : [],
      required: Boolean(required),
    });

    await recordAudit({ action: 'CREATE', entity: 'CustomField', entityId: field._id, details: `Added custom field "${name}" on ${entity}`, req });
    res.status(201).json(field);
  } catch (err) {
    console.error(err.message);
    if (err.code === 11000) return res.status(400).json({ msg: 'A field with this key already exists for this entity' });
    res.status(500).send('Server error');
  }
});

// Delete custom field
router.delete('/:id', [auth, authorizeRoles('admin', 'CEO')], async (req, res) => {
  try {
    const field = await CustomField.findOneAndDelete(scopeToOrg(req, { _id: req.params.id }));
    if (!field) return res.status(404).json({ msg: 'Custom field not found' });
    res.json({ msg: 'Custom field deleted' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;
