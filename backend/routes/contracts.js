const express = require('express');
const Contract = require('../models/Contract');
const Customer = require('../models/Customer');
const Deal = require('../models/Deal');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const { scopeToOrg, sanitizeTenantBody, assertSameTenant } = require('../utils/crmAutomation');

const router = express.Router();

/**
 * @route   GET /api/contracts
 * @desc    Get all contracts
 * @access  Private
 */
router.get('/', [auth, authorizePermissions('contracts.read')], async (req, res) => {
  try {
    const query = scopeToOrg(req, req.query.includeDeleted === 'true' ? {} : { isDeleted: { $ne: true } });
    const contracts = await Contract.find(query)
      .populate('customer', 'name email')
      .populate('deal', 'title')
      .sort({ createdAt: -1 });
    res.json(contracts);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

/**
 * @route   POST /api/contracts
 * @desc    Create a contract
 * @access  Private
 */
router.post('/', [auth, authorizePermissions('contracts.create')], async (req, res) => {
  try {
    const cleanBody = sanitizeTenantBody(req.body);
    if (cleanBody.customer) await assertSameTenant(req, Customer, cleanBody.customer, 'Customer');
    if (cleanBody.deal) await assertSameTenant(req, Deal, cleanBody.deal, 'Deal');

    const newContract = new Contract({
      ...cleanBody,
      organizationId: req.organizationId || null,
    });
    const contract = await newContract.save();
    res.json(contract);
  } catch (err) {
    console.error(err.message);
    if (err.status) return res.status(err.status).json({ msg: err.message });
    res.status(500).send('Server error');
  }
});

/**
 * @route   GET /api/contracts/:id
 * @desc    Get contract by ID
 * @access  Private
 */
router.get('/:id', [auth, authorizePermissions('contracts.read')], async (req, res) => {
  try {
    const contract = await Contract.findOne(scopeToOrg(req, { _id: req.params.id }))
      .populate('customer', 'name email')
      .populate('deal', 'title');
    
    if (!contract) return res.status(404).json({ msg: 'Contract not found' });
    res.json(contract);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

/**
 * @route   PUT /api/contracts/:id
 * @desc    Update a contract
 * @access  Private
 */
router.put('/:id', [auth, authorizePermissions('contracts.update')], async (req, res) => {
  try {
    const contract = await Contract.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      { $set: sanitizeTenantBody(req.body) },
      { returnDocument: 'after' }
    );
    res.json(contract);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

/**
 * @route   DELETE /api/contracts/:id
 * @desc    Delete a contract
 * @access  Private
 */
router.delete('/:id', [auth, authorizePermissions('contracts.delete')], async (req, res) => {
  try {
    const contract = await Contract.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      { isDeleted: true, deletedAt: new Date() },
      { returnDocument: 'after' }
    );
    if (!contract) return res.status(404).json({ msg: 'Contract not found' });
    res.json({ msg: 'Contract archived' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

router.put('/:id/restore', [auth, authorizePermissions('contracts.update')], async (req, res) => {
  try {
    const contract = await Contract.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      { isDeleted: false, deletedAt: null },
      { returnDocument: 'after' }
    );
    if (!contract) return res.status(404).json({ msg: 'Contract not found' });
    res.json(contract);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;
