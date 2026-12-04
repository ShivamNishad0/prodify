const express = require('express');
const auth = require('../middleware/auth');
const Article = require('../models/Article');
const { scopeToOrg } = require('../utils/crmAutomation');

const router = express.Router();

// Public Knowledge Base articles
router.get('/public', async (req, res) => {
  try {
    const { category, search } = req.query;
    const query = { isPublished: true };
    if (category) query.category = category;
    if (search) {
      const regex = { $regex: search, $options: 'i' };
      query.$or = [{ title: regex }, { content: regex }];
    }
    const articles = await Article.find(query).select('title slug category content views updatedAt').sort({ updatedAt: -1 });
    res.json(articles);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get all org articles
router.get('/', auth, async (req, res) => {
  try {
    const articles = await Article.find(scopeToOrg(req, {})).populate('author', 'name').sort({ updatedAt: -1 });
    res.json(articles);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Create article
router.post('/', auth, async (req, res) => {
  try {
    const { title, category, content, isPublished } = req.body;
    if (!title || !content) return res.status(400).json({ msg: 'title and content are required' });

    const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}-${Date.now().toString().slice(-4)}`;
    const article = await Article.create({
      organizationId: req.organizationId || null,
      title,
      slug,
      category: category || 'General',
      content,
      isPublished: isPublished !== undefined ? isPublished : true,
      author: req.user.id,
    });
    res.status(201).json(article);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Update article
router.put('/:id', auth, async (req, res) => {
  try {
    const article = await Article.findOneAndUpdate(
      scopeToOrg(req, { _id: req.params.id }),
      { $set: req.body },
      { new: true }
    );
    if (!article) return res.status(404).json({ msg: 'Article not found' });
    res.json(article);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Delete article
router.delete('/:id', auth, async (req, res) => {
  try {
    const article = await Article.findOneAndDelete(scopeToOrg(req, { _id: req.params.id }));
    if (!article) return res.status(404).json({ msg: 'Article not found' });
    res.json({ msg: 'Article deleted' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;
