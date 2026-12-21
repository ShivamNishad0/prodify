const express = require('express');
const auth = require('../middleware/auth');
const { authorizePermissions } = require('../middleware/roleAuth');
const Task = require('../models/Task');
const User = require('../models/User');
const {
  scopeToOrg,
  scopeRecordAccess,
  sanitizeTenantBody,
  logActivity,
  notifyUser,
  recordAudit,
} = require('../utils/crmAutomation');

const router = express.Router();

function computeNextDueDate(currentDueDate, frequency = 'weekly', interval = 1) {
  const base = currentDueDate ? new Date(currentDueDate) : new Date();
  const next = new Date(base);
  if (frequency === 'daily') next.setDate(next.getDate() + interval);
  else if (frequency === 'monthly') next.setMonth(next.getMonth() + interval);
  else next.setDate(next.getDate() + 7 * interval);
  return next;
}

// Export tasks & meetings as iCalendar (.ics) for Google/Outlook Calendar sync
router.get('/calendar.ics', [auth, authorizePermissions('tasks.read')], async (req, res) => {
  try {
    const tasks = await Task.find(scopeRecordAccess(req, { dueDate: { $ne: null } }, 'assignedTo')).lean();
    const formatIcsDate = (d) => new Date(d).toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';

    const events = tasks.map((t) => {
      const start = formatIcsDate(t.dueDate);
      const end = formatIcsDate(new Date(new Date(t.dueDate).getTime() + 30 * 60 * 1000));
      return [
        'BEGIN:VEVENT',
        `UID:${t._id}@prodify.crm`,
        `DTSTAMP:${formatIcsDate(t.createdAt || new Date())}`,
        `DTSTART:${start}`,
        `DTEND:${end}`,
        `SUMMARY:${String(t.title || '').replace(/\r?\n/g, ' ')}`,
        `DESCRIPTION:${String(t.description || '').replace(/\r?\n/g, ' ')}${t.meetingLink ? ` | Meeting: ${t.meetingLink}` : ''}`,
        'END:VEVENT',
      ].join('\r\n');
    });

    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Prodify CRM//Tasks Calendar//EN',
      ...events,
      'END:VCALENDAR',
    ].join('\r\n');

    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.attachment('prodify-calendar.ics');
    res.send(ics);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Team workload & task completion reports
router.get('/reports/summary', [auth, authorizePermissions('tasks.read')], async (req, res) => {
  try {
    const tasks = await Task.find(scopeToOrg(req, {}))
      .populate('assignedTo', 'name email role')
      .lean();

    const now = new Date();
    const byUserMap = new Map();
    const byType = {};
    let completed = 0;
    let overdue = 0;

    for (const t of tasks) {
      byType[t.type || 'other'] = (byType[t.type || 'other'] || 0) + 1;
      const isDone = t.status === 'completed';
      const isOver = !isDone && t.status !== 'cancelled' && t.dueDate && new Date(t.dueDate) < now;
      if (isDone) completed += 1;
      if (isOver) overdue += 1;

      const uid = t.assignedTo?._id ? String(t.assignedTo._id) : 'unassigned';
      if (!byUserMap.has(uid)) {
        byUserMap.set(uid, {
          userId: uid,
          name: t.assignedTo?.name || 'Unassigned',
          total: 0,
          pending: 0,
          inProgress: 0,
          completed: 0,
          overdue: 0,
        });
      }
      const entry = byUserMap.get(uid);
      entry.total += 1;
      if (isDone) entry.completed += 1;
      else if (t.status === 'in_progress') entry.inProgress += 1;
      else if (t.status === 'pending') entry.pending += 1;
      if (isOver) entry.overdue += 1;
    }

    res.json({
      total: tasks.length,
      completed,
      overdue,
      completionRate: tasks.length > 0 ? Math.round((completed / tasks.length) * 100) : 0,
      byType,
      workload: Array.from(byUserMap.values()),
    });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Escalate overdue tasks (bumps priority to urgent & notifies assignee + managers)
router.post('/escalate-overdue', [auth, authorizePermissions('tasks.update')], async (req, res) => {
  try {
    const now = new Date();
    const overdueTasks = await Task.find(scopeToOrg(req, {
      dueDate: { $lt: now },
      status: { $nin: ['completed', 'cancelled'] },
      escalatedAt: null,
    }));

    const managers = await User.find(scopeToOrg(req, { role: { $in: ['Manager', 'CEO', 'admin', 'Organization Owner'] } })).select('_id');

    for (const t of overdueTasks) {
      t.priority = 'urgent';
      t.escalatedAt = now;
      await t.save();

      if (t.assignedTo) {
        await notifyUser({
          organizationId: req.organizationId || null,
          userId: t.assignedTo,
          message: `OVERDUE ESCALATION: "${t.title}" is overdue and marked Urgent`,
          type: 'error',
        });
      }
      for (const m of managers) {
        await notifyUser({
          organizationId: req.organizationId || null,
          userId: m._id,
          message: `Escalated overdue task: "${t.title}"`,
          type: 'warning',
        });
      }
    }

    res.json({ escalatedCount: overdueTasks.length });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get all tasks (supports ?scope=mine|team, ?status=, ?type=, ?priority=, ?relatedId=)
router.get('/', [auth, authorizePermissions('tasks.read')], async (req, res) => {
  try {
    const { status, priority, type, assignedTo, scope, relatedId } = req.query;
    let query = scopeRecordAccess(req, {}, 'assignedTo');
    if (scope === 'mine') query.assignedTo = req.user.id;
    if (status) query.status = status;
    if (priority) query.priority = priority;
    if (type) query.type = type;
    if (assignedTo) query.assignedTo = assignedTo;
    if (relatedId) query['relatedTo.id'] = relatedId;

    const tasks = await Task.find(query)
      .populate('assignedTo', 'name email')
      .populate('dependencies', 'title status')
      .populate('comments.user', 'name')
      .sort({ dueDate: 1, createdAt: -1 });
    res.json(tasks);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get today's tasks (daily agenda)
router.get('/today', [auth, authorizePermissions('tasks.read')], async (req, res) => {
  try {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date();
    end.setHours(23, 59, 59, 999);

    const tasks = await Task.find(scopeRecordAccess(req, {
      dueDate: { $gte: start, $lte: end },
    }, 'assignedTo')).populate('assignedTo', 'name').sort({ dueTime: 1 });
    res.json(tasks);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Get overdue tasks
router.get('/overdue', [auth, authorizePermissions('tasks.read')], async (req, res) => {
  try {
    const now = new Date();
    const tasks = await Task.find(scopeRecordAccess(req, {
      dueDate: { $lt: now },
      status: { $nin: ['completed', 'cancelled'] },
    }, 'assignedTo')).populate('assignedTo', 'name').sort({ dueDate: 1 });
    res.json(tasks);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Create task / meeting / call log
router.post('/', [auth, authorizePermissions('tasks.create')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    const task = await Task.create({
      ...clean,
      organizationId: req.organizationId || null,
      assignedTo: clean.assignedTo || req.user.id,
    });

    if (task.assignedTo && String(task.assignedTo) !== String(req.user.id)) {
      await notifyUser({
        organizationId: req.organizationId || null,
        userId: task.assignedTo,
        message: `New ${task.type} task assigned: "${task.title}"`,
        type: 'info',
      });
    }

    if (task.relatedTo?.model && task.relatedTo?.id) {
      await logActivity({
        organizationId: req.organizationId || null,
        type: ['call', 'email', 'meeting'].includes(task.type) ? task.type : 'task',
        description: `${task.type.toUpperCase()}: ${task.title}`,
        model: task.relatedTo.model === 'Contact' ? 'Customer' : task.relatedTo.model,
        id: task.relatedTo.id,
        performedBy: req.user.id,
      });
    }

    await recordAudit({ action: 'CREATE', entity: 'Task', entityId: task._id, details: `Created task "${task.title}"`, req });
    res.status(201).json(task);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Update task
router.put('/:id', [auth, authorizePermissions('tasks.update')], async (req, res) => {
  try {
    const clean = sanitizeTenantBody(req.body);
    const task = await Task.findOneAndUpdate(
      scopeRecordAccess(req, { _id: req.params.id }, 'assignedTo'),
      { ...clean, updatedAt: Date.now() },
      { returnDocument: 'after' }
    ).populate('assignedTo', 'name email');
    if (!task) return res.status(404).json({ msg: 'Task not found' });
    res.json(task);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Complete task (checks dependencies + spawns next recurring task if enabled)
router.put('/:id/complete', [auth, authorizePermissions('tasks.update')], async (req, res) => {
  try {
    const task = await Task.findOne(scopeRecordAccess(req, { _id: req.params.id }, 'assignedTo'))
      .populate('dependencies', 'title status');
    if (!task) return res.status(404).json({ msg: 'Task not found' });

    const blocking = (task.dependencies || []).filter((d) => d.status !== 'completed');
    if (blocking.length > 0) {
      return res.status(400).json({
        msg: `Cannot complete until dependency "${blocking[0].title}" is completed`,
      });
    }

    task.status = 'completed';
    task.completedAt = new Date();
    await task.save();

    let nextRecurringTask = null;
    if (task.recurrence?.enabled) {
      const nextDate = computeNextDueDate(task.dueDate, task.recurrence.frequency, task.recurrence.interval || 1);
      if (!task.recurrence.endDate || nextDate <= new Date(task.recurrence.endDate)) {
        nextRecurringTask = await Task.create({
          organizationId: task.organizationId,
          title: task.title,
          description: task.description,
          type: task.type,
          priority: task.priority,
          dueDate: nextDate,
          dueTime: task.dueTime,
          assignedTo: task.assignedTo,
          relatedTo: task.relatedTo,
          recurrence: task.recurrence,
          meetingLink: task.meetingLink,
        });
      }
    }

    if (task.relatedTo?.model && task.relatedTo?.id) {
      await logActivity({
        organizationId: req.organizationId || null,
        type: 'task',
        description: `Completed ${task.type}: ${task.title}`,
        model: task.relatedTo.model === 'Contact' ? 'Customer' : task.relatedTo.model,
        id: task.relatedTo.id,
        performedBy: req.user.id,
      });
    }

    res.json({ task, nextRecurringTask });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Add comment to task
router.post('/:id/comments', [auth, authorizePermissions('tasks.update')], async (req, res) => {
  try {
    const { text } = req.body;
    if (!text) return res.status(400).json({ msg: 'Comment text is required' });

    const task = await Task.findOneAndUpdate(
      scopeRecordAccess(req, { _id: req.params.id }, 'assignedTo'),
      { $push: { comments: { user: req.user.id, text } } },
      { returnDocument: 'after' }
    ).populate('comments.user', 'name');

    if (!task) return res.status(404).json({ msg: 'Task not found' });
    res.json(task);
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

// Delete task
router.delete('/:id', [auth, authorizePermissions('tasks.delete')], async (req, res) => {
  try {
    const task = await Task.findOneAndDelete(scopeRecordAccess(req, { _id: req.params.id }, 'assignedTo'));
    if (!task) return res.status(404).json({ msg: 'Task not found' });
    await recordAudit({ action: 'DELETE', entity: 'Task', entityId: task._id, details: `Deleted task "${task.title}"`, req });
    res.json({ msg: 'Task deleted' });
  } catch (err) {
    console.error(err.message);
    res.status(500).send('Server error');
  }
});

module.exports = router;
