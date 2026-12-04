const express = require('express');
const auth = require('../middleware/auth');
const Lead = require('../models/Lead');
const Deal = require('../models/Deal');
const Customer = require('../models/Customer');
const { scopeToOrg } = require('../utils/crmAutomation');

const router = express.Router();

async function generateWithGeminiIfAvailable(prompt) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    return data?.candidates?.[0]?.content?.parts?.[0]?.text || null;
  } catch {
    return null;
  }
}

// AI Email Drafting
router.post('/draft-email', auth, async (req, res) => {
  try {
    const { recipientName = 'there', company = '', purpose = 'follow-up', tone = 'professional', keyPoints = '' } = req.body;

    const aiPrompt = `Write a concise, ${tone} CRM ${purpose} email to ${recipientName}${company ? ` at ${company}` : ''}. Key points: ${keyPoints || 'introduce Prodify CRM and schedule a quick 15-minute call'}. Include a Subject line at the top.`;
    const geminiDraft = await generateWithGeminiIfAvailable(aiPrompt);

    if (geminiDraft) {
      return res.json({ source: 'gemini', draft: geminiDraft });
    }

    const subject = purpose === 'proposal'
      ? `Proposal for ${company || recipientName} — Prodify CRM`
      : `Quick follow-up${company ? ` with ${company}` : ''}`;

    const draft = `Subject: ${subject}\n\nHi ${recipientName},\n\nI hope you're doing well. I wanted to follow up regarding ${keyPoints || 'how we can help streamline your sales and customer operations'}.\n\nWould you be available for a brief 15-minute call this week to discuss next steps?\n\nBest regards,\nProdify CRM Team`;

    res.json({ source: 'template', draft });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// AI Next-Best-Action Advisor for open deals & hot leads
router.post('/next-best-action', auth, async (req, res) => {
  try {
    const [hotLeads, openDeals] = await Promise.all([
      Lead.find(scopeToOrg(req, { status: { $ne: 'converted' } })).sort({ score: -1 }).limit(5),
      Deal.find(scopeToOrg(req, { stage: { $nin: ['closed_won', 'closed_lost'] }, isDeleted: { $ne: true } }))
        .populate('customer', 'name')
        .sort({ value: -1 })
        .limit(5),
    ]);

    const recommendations = [];

    for (const lead of hotLeads) {
      recommendations.push({
        entity: 'Lead',
        id: lead._id,
        title: lead.name,
        priority: lead.score >= 70 ? 'high' : 'medium',
        action: lead.score >= 70
          ? `Convert hot lead (${lead.score}/100) and create a pipeline deal`
          : `Schedule qualification call with ${lead.name} (${lead.company || 'No company'})`,
      });
    }

    for (const deal of openDeals) {
      const daysOpen = Math.floor((Date.now() - new Date(deal.updatedAt).getTime()) / (1000 * 60 * 60 * 24));
      recommendations.push({
        entity: 'Deal',
        id: deal._id,
        title: deal.title,
        priority: deal.stage === 'negotiation' || daysOpen > 7 ? 'high' : 'medium',
        action: deal.stage === 'negotiation'
          ? `Send final Quotation / Contract to close $${deal.value || 0}`
          : daysOpen > 7
            ? `Deal idle for ${daysOpen} days — send follow-up email`
            : `Advance "${deal.title}" from ${deal.stage} to next stage`,
      });
    }

    res.json({ recommendations });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Natural Language CRM Search
router.post('/nl-search', auth, async (req, res) => {
  try {
    const q = String(req.body.query || '').toLowerCase();
    if (!q) return res.json({ leads: [], deals: [], customers: [] });

    const leadQuery = scopeToOrg(req, {});
    const dealQuery = scopeToOrg(req, { isDeleted: { $ne: true } });
    const customerQuery = scopeToOrg(req, { isDeleted: { $ne: true } });

    if (q.includes('hot')) leadQuery.score = { $gte: 70 };
    if (q.includes('website')) leadQuery.source = 'website';
    if (q.includes('referral')) leadQuery.source = 'referral';
    if (q.includes('won')) dealQuery.stage = 'closed_won';
    if (q.includes('negotiation')) dealQuery.stage = 'negotiation';
    if (q.includes('high value') || q.includes('big')) dealQuery.value = { $gte: 50000 };

    const [leads, deals, customers] = await Promise.all([
      Lead.find(leadQuery).sort({ score: -1 }).limit(10),
      Deal.find(dealQuery).sort({ value: -1 }).limit(10),
      Customer.find(customerQuery).sort({ createdAt: -1 }).limit(10),
    ]);

    res.json({ leads, deals, customers });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;
