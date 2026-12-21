const express = require('express');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const Article = require('../models/Article');
const { scopeToOrg, sanitizeTenantBody } = require('../utils/crmAutomation');

const router = express.Router();

function normalizeTags(tags) {
  if (!tags) return [];
  if (Array.isArray(tags)) {
    return [...new Set(tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean))];
  }
  return [...new Set(String(tags).split(',').map((t) => t.trim().toLowerCase()).filter(Boolean))];
}

// Public Knowledge Base articles (only published + public visibility)
router.get('/public', async (req, res) => {
  try {
    const { category, tag, search } = req.query;
    const query = { isPublished: true, visibility: 'public' };
    if (category && category !== 'all') query.category = category;
    if (tag) query.tags = String(tag).toLowerCase();
    if (search) {
      const regex = { $regex: search, $options: 'i' };
      query.$or = [{ title: regex }, { content: regex }, { category: regex }, { tags: regex }];
    }
    const articles = await Article.find(query)
      .select('title slug category tags content views helpfulCount notHelpfulCount version updatedAt')
      .sort({ updatedAt: -1 });
    res.json(articles);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Suggest articles for ticket deflection / search
router.get('/suggest', auth, async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json([]);
    const words = q.split(/\s+/).filter((w) => w.length >= 3).slice(0, 6);
    if (words.length === 0) return res.json([]);
    const regex = { $regex: words.join('|'), $options: 'i' };
    const articles = await Article.find(
      scopeToOrg(req, {
        isPublished: true,
        $or: [{ title: regex }, { content: regex }, { tags: regex }, { category: regex }],
      })
    )
      .select('title slug category tags visibility views helpfulCount notHelpfulCount')
      .sort({ helpfulCount: -1, views: -1 })
      .limit(5);
    res.json(articles);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Article analytics summary
router.get('/analytics/summary', [auth, authorizePermissions('kb.read')], async (req, res) => {
  try {
    const articles = await Article.find(scopeToOrg(req, {}))
      .select('title category visibility isPublished views helpfulCount notHelpfulCount version updatedAt')
      .lean();

    let totalViews = 0;
    let totalHelpful = 0;
    let totalNotHelpful = 0;
    let publicCount = 0;
    let internalCount = 0;
    const categoryCounts = {};

    for (const art of articles) {
      totalViews += art.views || 0;
      totalHelpful += art.helpfulCount || 0;
      totalNotHelpful += art.notHelpfulCount || 0;
      if (art.visibility === 'internal') internalCount += 1;
      else publicCount += 1;
      const cat = art.category || 'General';
      categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
    }

    const totalVotes = totalHelpful + totalNotHelpful;
    const helpfulRatio = totalVotes ? Math.round((totalHelpful / totalVotes) * 100) : 100;
    const topViewed = [...articles].sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 5);
    const needsImprovement = [...articles]
      .filter((a) => (a.notHelpfulCount || 0) > 0)
      .sort((a, b) => (b.notHelpfulCount || 0) - (a.notHelpfulCount || 0))
      .slice(0, 5);

    res.json({
      totalArticles: articles.length,
      publicCount,
      internalCount,
      totalViews,
      totalHelpful,
      totalNotHelpful,
      helpfulRatio,
      byCategory: Object.entries(categoryCounts).map(([category, count]) => ({ category, count })),
      topViewed,
      needsImprovement,
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Get all org articles (public + internal)
router.get('/', [auth, authorizePermissions('kb.read')], async (req, res) => {
  try {
    const { category, tag, visibility, search } = req.query;
    const query = scopeToOrg(req, {});
    if (category && category !== 'all') query.category = category;
    if (tag) query.tags = String(tag).toLowerCase();
    if (visibility && visibility !== 'all') query.visibility = visibility;
    if (search) {
      const regex = { $regex: search, $options: 'i' };
      query.$and = [
        ...(query.$and || []),
        { $or: [{ title: regex }, { content: regex }, { category: regex }, { tags: regex }] },
      ];
    }

    const articles = await Article.find(query)
      .populate('author', 'name')
      .populate('lastEditedBy', 'name')
      .sort({ updatedAt: -1 });
    res.json(articles);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Related article suggestions
router.get('/:id/related', [auth, authorizePermissions('kb.read')], async (req, res) => {
  try {
    const article = await Article.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!article) return res.status(404).json({ msg: 'Article not found' });

    const orFilters = [{ category: article.category }];
    if (article.tags && article.tags.length > 0) {
      orFilters.push({ tags: { $in: article.tags } });
    }
    if (article.relatedArticles && article.relatedArticles.length > 0) {
      orFilters.push({ _id: { $in: article.relatedArticles } });
    }

    const related = await Article.find(
      scopeToOrg(req, {
        _id: { $ne: article._id },
        isPublished: true,
        $or: orFilters,
      })
    )
      .select('title slug category tags visibility views helpfulCount')
      .sort({ helpfulCount: -1, views: -1 })
      .limit(5);

    res.json(related);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Create article
router.post('/', [auth, authorizePermissions('kb.create')], async (req, res) => {
  try {
    const cleanBody = sanitizeTenantBody(req.body);
    const { title, category, content, isPublished, visibility, tags } = cleanBody;
    if (!title || !content) return res.status(400).json({ msg: 'title and content are required' });

    const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')}-${Date.now().toString().slice(-4)}`;
    const normalizedTags = normalizeTags(tags);

    const article = await Article.create({
      organizationId: req.organizationId || null,
      title,
      slug,
      category: category || 'General',
      tags: normalizedTags,
      content,
      visibility: visibility === 'internal' ? 'internal' : 'public',
      isPublished: isPublished !== undefined ? Boolean(isPublished) : true,
      version: 1,
      versions: [],
      author: req.user.id,
      lastEditedBy: req.user.id,
    });
    res.status(201).json(article);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Update article (automatically snapshots previous version)
router.put('/:id', [auth, authorizePermissions('kb.update')], async (req, res) => {
  try {
    const cleanBody = sanitizeTenantBody(req.body);
    const article = await Article.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!article) return res.status(404).json({ msg: 'Article not found' });

    const contentChanged =
      (cleanBody.title && cleanBody.title !== article.title) ||
      (cleanBody.content && cleanBody.content !== article.content);

    if (contentChanged) {
      article.versions.push({
        version: article.version || 1,
        title: article.title,
        content: article.content,
        category: article.category,
        tags: article.tags,
        changeNote: cleanBody.changeNote || 'Updated article',
        editedBy: article.lastEditedBy || article.author || req.user.id,
        editedAt: article.updatedAt || new Date(),
      });
      article.version = (article.version || 1) + 1;
    }

    if (cleanBody.title !== undefined) article.title = cleanBody.title;
    if (cleanBody.content !== undefined) article.content = cleanBody.content;
    if (cleanBody.category !== undefined) article.category = cleanBody.category;
    if (cleanBody.tags !== undefined) article.tags = normalizeTags(cleanBody.tags);
    if (cleanBody.visibility !== undefined) {
      article.visibility = cleanBody.visibility === 'internal' ? 'internal' : 'public';
    }
    if (cleanBody.isPublished !== undefined) article.isPublished = Boolean(cleanBody.isPublished);
    article.lastEditedBy = req.user.id;

    await article.save();
    res.json(article);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Restore an older version
router.post('/:id/restore/:versionNumber', [auth, authorizePermissions('kb.update')], async (req, res) => {
  try {
    const targetVer = Number(req.params.versionNumber);
    const article = await Article.findOne(scopeToOrg(req, { _id: req.params.id }));
    if (!article) return res.status(404).json({ msg: 'Article not found' });

    const snapshot = article.versions.find((v) => v.version === targetVer);
    if (!snapshot) return res.status(404).json({ msg: 'Version not found' });

    article.versions.push({
      version: article.version || 1,
      title: article.title,
      content: article.content,
      category: article.category,
      tags: article.tags,
      changeNote: `Restored from v${targetVer}`,
      editedBy: req.user.id,
      editedAt: new Date(),
    });
    article.title = snapshot.title;
    article.content = snapshot.content;
    article.category = snapshot.category;
    article.tags = snapshot.tags;
    article.version = (article.version || 1) + 1;
    article.lastEditedBy = req.user.id;

    await article.save();
    res.json(article);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Track view
router.post('/:id/view', async (req, res) => {
  try {
    const article = await Article.findByIdAndUpdate(
      req.params.id,
      { $inc: { views: 1 } },
      { returnDocument: 'after' }
    ).select('views');
    if (!article) return res.status(404).json({ msg: 'Article not found' });
    res.json({ views: article.views });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Helpful / Not helpful feedback
router.post('/:id/feedback', async (req, res) => {
  try {
    const helpful = Boolean(req.body.helpful);
    const comment = (req.body.comment || '').trim();
    const update = {
      $inc: helpful ? { helpfulCount: 1 } : { notHelpfulCount: 1 },
      $push: {
        feedback: {
          helpful,
          comment,
          user: req.user?.id || null,
          createdAt: new Date(),
        },
      },
    };
    const article = await Article.findByIdAndUpdate(req.params.id, update, { returnDocument: 'after' })
      .select('helpfulCount notHelpfulCount');
    if (!article) return res.status(404).json({ msg: 'Article not found' });
    res.json(article);
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

// Delete article
router.delete('/:id', [auth, authorizePermissions('kb.delete')], async (req, res) => {
  try {
    const article = await Article.findOneAndDelete(scopeToOrg(req, { _id: req.params.id }));
    if (!article) return res.status(404).json({ msg: 'Article not found' });
    res.json({ msg: 'Article deleted' });
  } catch (err) {
    console.error(err.message);
    res.status(500).json({ msg: 'Server error' });
  }
});

module.exports = router;
