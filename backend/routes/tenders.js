const express = require('express');
const router = express.Router();
const Tender = require('../models/Tender');
const auth = require('../middleware/auth');
const { authorizeRoles } = require('../middleware/roleAuth');
const { scopeToOrg, sanitizeTenantBody } = require('../utils/crmAutomation');

// @route   GET api/tenders
// @desc    Get all tenders
// @access  Private
router.get('/', auth, async (req, res) => {
  try {
    const { 
      category, 
      organization, 
      status, 
      location, 
      search,
      sortBy = 'createdAt',
      order = 'desc',
      page = 1,
      limit = 10 
    } = req.query;

    // Build filter object
    const filter = {};
    
    if (category) filter.category = category;
    if (organization) filter.organization = { $regex: organization, $options: 'i' };
    if (status) filter.status = status;
    if (location) filter.location = { $regex: location, $options: 'i' };
    
    // Search functionality
    if (search) {
      filter.$or = [
        { title: { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } },
        { tenderId: { $regex: search, $options: 'i' } }
      ];
    }

    // Calculate pagination
    const skip = (parseInt(page) - 1) * parseInt(limit);

    // Build sort object
    const sort = {};
    sort[sortBy] = order === 'asc' ? 1 : -1;

    const scopedFilter = scopeToOrg(req, filter);
    const tenders = await Tender.find(scopedFilter)
      .sort(sort)
      .skip(skip)
      .limit(parseInt(limit))
      .select('-termsConditions -eligibility');

    const total = await Tender.countDocuments(scopedFilter);

    res.json({
      tenders,
      pagination: {
        total,
        page: parseInt(page),
        pages: Math.ceil(total / parseInt(limit)),
        limit: parseInt(limit)
      }
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

// @route   GET api/tenders/:id
// @desc    Get single tender by ID
// @access  Public
router.get('/:id', auth, async (req, res) => {
  try {
    const tender = await Tender.findOne(scopeToOrg(req, { _id: req.params.id }));
    
    if (!tender) {
      return res.status(404).json({ msg: 'Tender not found' });
    }

    res.json(tender);
  } catch (err) {
    console.error(err.message);
    if (err.kind === 'ObjectId') {
      return res.status(404).json({ msg: 'Tender not found' });
    }
    res.status(500).send('Server Error');
  }
});

// @route   GET api/tenders/search/:query
// @desc    Search tenders
// @access  Public
router.get('/search/:query', auth, async (req, res) => {
  try {
    const query = req.params.query;
    
    const tenders = await Tender.find(scopeToOrg(req, {
      $or: [
        { title: { $regex: query, $options: 'i' } },
        { description: { $regex: query, $options: 'i' } },
        { organization: { $regex: query, $options: 'i' } },
        { tenderId: { $regex: query, $options: 'i' } }
      ]
    }))
    .select('title organization tenderId category estimatedValue applicationDeadline status location')
    .limit(20);

    res.json(tenders);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

// @route   GET api/tenders/categories
// @desc    Get all unique categories
// @access  Public
router.get('/categories/list', auth, async (req, res) => {
  try {
    const categories = await Tender.distinct('category', scopeToOrg(req, {}));
    res.json(categories);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

// @route   POST api/tenders
// @desc    Create a new tender (Admin only)
// @access  Private (Admin)
router.post('/', [auth, authorizeRoles('admin', 'ceo', 'manager')], async (req, res) => {
  try {
    const newTender = new Tender({
      ...sanitizeTenantBody(req.body),
      organizationId: req.organizationId || null,
    });
    const tender = await newTender.save();
    res.json(tender);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

// @route   PUT api/tenders/:id
// @desc    Update a tender (Admin only)
// @access  Private (Admin)
router.put('/:id', [auth, authorizeRoles('admin', 'ceo', 'manager')], async (req, res) => {
  try {
    let tender = await Tender.findOne(scopeToOrg(req, { _id: req.params.id }));

    if (!tender) {
      return res.status(404).json({ msg: 'Tender not found' });
    }

    tender = await Tender.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      { $set: sanitizeTenantBody(req.body) },
      { returnDocument: 'after' }
    );

    res.json(tender);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

// @route   DELETE api/tenders/:id
// @desc    Delete a tender (Admin only)
// @access  Private (Admin)
router.delete('/:id', [auth, authorizeRoles('admin', 'ceo', 'manager')], async (req, res) => {
  try {
    const tender = await Tender.findOne(scopeToOrg(req, { _id: req.params.id }));

    if (!tender) {
      return res.status(404).json({ msg: 'Tender not found' });
    }

    await Tender.findOneAndDelete(scopeToOrg(req, { _id: req.params.id }));
    res.json({ msg: 'Tender removed' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server Error');
  }
});

module.exports = router;
