/**
 * ============================================================================
 * 双轨日历 · Work & Life — Google Apps Script 极简云同步服务端
 *
 * 功能：
 *   1. 双向同步 Google Calendar（手机记的写入谷歌日历，谷歌日历改的拉回手机）
 *   2. 自动备份全量数据（含未排期灵感箱 & 每日随记）到你自己的 Google Drive
 *      —— 换新手机或电脑登录同一链接 + 口令，1 秒平移全部数据
 *   3. 零配置：不需要 console.cloud.google.com，不需要 OAuth Client ID，永不掉登录
 * ============================================================================
 */

// 1. 【必填】请改成你自己专属的访问口令（任意字母+数字组合，防他人调用）
const SECRET_KEY = '请改成你自己的口令_例如MyCal2026';

// 2. 【可选】如果你想把「工作」和「生活」同步到不同的 Google 日历，在这里填日历名称；
//    保持为空字符串 '' 则全部同步到你的默认主日历，并自动加上 [工作] / [生活] 前缀区分
const WORK_CALENDAR_NAME = '';
const LIFE_CALENDAR_NAME = '';

// 3. Google Drive 中保存你全量数据的私有文件名（会自动创建在你自己的云端硬盘根目录）
const CLOUD_FILE_NAME = 'worklife_calendar_cloud_v1.json';

// 同步 Google 日历的时间窗口（向前 30 天 ~ 向后 90 天）
const SYNC_PAST_DAYS = 30;
const SYNC_FUTURE_DAYS = 90;

// ============================================================================
// HTTP 入口：GET (测试连接) & POST (全量双向同步)
// ============================================================================

function doGet(e) {
  try {
    const key = (e && e.parameter && e.parameter.key) || '';
    if (!verifyKey_(key)) {
      return jsonOut_({ ok: false, error: '访问口令不正确，请检查脚本中的 SECRET_KEY 与 App 中填写是否一致' });
    }
    const workCal = getTargetCalendar_(WORK_CALENDAR_NAME);
    const lifeCal = getTargetCalendar_(LIFE_CALENDAR_NAME);
    return jsonOut_({
      ok: true,
      message: '连接成功',
      workCalendar: workCal.getName(),
      lifeCalendar: lifeCal.getName(),
      timeZone: Session.getScriptTimeZone()
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) || '{}';
    const body = JSON.parse(raw);

    if (!verifyKey_(body.key || '')) {
      return jsonOut_({ ok: false, error: '访问口令不正确' });
    }

    if (body.action === 'ping') {
      const workCal = getTargetCalendar_(WORK_CALENDAR_NAME);
      const lifeCal = getTargetCalendar_(LIFE_CALENDAR_NAME);
      return jsonOut_({
        ok: true,
        message: '连接成功',
        workCalendar: workCal.getName(),
        lifeCalendar: lifeCal.getName()
      });
    }

    const result = handleFullSync_(body);
    return jsonOut_(result);
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function verifyKey_(key) {
  if (!SECRET_KEY || SECRET_KEY === '请改成你自己的口令_例如MyCal2026') {
    return Boolean(key && key === SECRET_KEY);
  }
  return key === SECRET_KEY;
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ============================================================================
// 核心双向同步逻辑（Drive 云端多端合并 + Google Calendar 双向同步）
// ============================================================================

function handleFullSync_(client) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const cloud = readCloudState_();
    const nowMs = Date.now();
    const cutoff90d = nowMs - 90 * 86400 * 1000;

    // 1. 合并删除记录（Tombstones，保留 90 天避免多设备删除复活）
    const deletedIds = {};
    const mergeDeletes = (src) => {
      if (!src || typeof src !== 'object') return;
      Object.keys(src).forEach((id) => {
        const ts = Number(src[id]) || nowMs;
        if (ts >= cutoff90d) {
          deletedIds[id] = Math.max(deletedIds[id] || 0, ts);
        }
      });
    };
    mergeDeletes(cloud.deletedIds);
    mergeDeletes(client.deletedIds);

    // 2. 合并本地与云端待办任务（按 id + updatedAt 取最新）
    const taskMap = {};
    (cloud.tasks || []).forEach((t) => {
      if (t && t.id && !(deletedIds[t.id] && deletedIds[t.id] >= (t.updatedAt || 0))) {
        taskMap[t.id] = Object.assign({}, t);
      }
    });
    (client.tasks || []).forEach((t) => {
      if (!t || !t.id) return;
      if (deletedIds[t.id] && deletedIds[t.id] >= (t.updatedAt || 0)) return;
      const existing = taskMap[t.id];
      if (!existing || (t.updatedAt || 0) >= (existing.updatedAt || 0)) {
        taskMap[t.id] = Object.assign({}, existing || {}, t);
      }
    });

    // 3. 合并每日随记（按 updatedAt 取最新）
    const memos = {};
    const memoTimestamps = {};
    const absorbMemos = (mObj, tsObj) => {
      if (!mObj || typeof mObj !== 'object') return;
      Object.keys(mObj).forEach((dateKey) => {
        const text = String(mObj[dateKey] || '');
        const ts = Number((tsObj && tsObj[dateKey]) || 0);
        if (!(dateKey in memos) || ts >= (memoTimestamps[dateKey] || 0)) {
          memos[dateKey] = text;
          memoTimestamps[dateKey] = ts;
        }
      });
    };
    absorbMemos(cloud.memos, cloud.memoTimestamps);
    absorbMemos(client.memos, client.memoTimestamps);

    // 3B. 合并本月/本周规划（按 planTimestamps 取最新）
    const plans = {};
    const planTimestamps = {};
    const absorbPlans = (pObj, tsObj) => {
      if (!pObj || typeof pObj !== 'object') return;
      Object.keys(pObj).forEach((planKey) => {
        const text = String(pObj[planKey] || '');
        const ts = Number((tsObj && tsObj[planKey]) || 0);
        if (!(planKey in plans) || ts >= (planTimestamps[planKey] || 0)) {
          plans[planKey] = text;
          planTimestamps[planKey] = ts;
        }
      });
    };
    absorbPlans(cloud.plans, cloud.planTimestamps);
    absorbPlans(client.plans, client.planTimestamps);

    // 3C. 合并每日生活节奏打卡（熬夜/运动/学习，按 updatedAt 取最新）
    const habits = {};
    const absorbHabits = (hObj) => {
      if (!hObj || typeof hObj !== 'object') return;
      Object.keys(hObj).forEach((dateKey) => {
        const rec = hObj[dateKey];
        if (!rec || typeof rec !== 'object') return;
        const ts = Number(rec.updatedAt || 0);
        if (!habits[dateKey] || ts >= Number(habits[dateKey].updatedAt || 0)) {
          habits[dateKey] = {
            sleep: rec.sleep === 'good' || rec.sleep === 'late' ? rec.sleep : '',
            sport: Boolean(rec.sport),
            study: Boolean(rec.study),
            updatedAt: ts
          };
        }
      });
    };
    absorbHabits(cloud.habits);
    absorbHabits(client.habits);

    let tasks = Object.keys(taskMap).map((k) => taskMap[k]);

    // 4. 同步 Google Calendar
    const stats = {
      pulledNew: 0,
      pulledUpdated: 0,
      pushedCreated: 0,
      pushedUpdated: 0,
      pushedDeleted: 0
    };

    const workCal = getTargetCalendar_(WORK_CALENDAR_NAME);
    const lifeCal = getTargetCalendar_(LIFE_CALENDAR_NAME);
    const sameCalendar = workCal.getId() === lifeCal.getId();
    const tz = workCal.getTimeZone() || Session.getScriptTimeZone() || 'Asia/Shanghai';

    // 4A. 执行本地待删除的 Google Calendar 日程
    const pendingDeletes = Array.isArray(client.deletedGoogleEvents) ? client.deletedGoogleEvents : [];
    const deletedGoogleIdSet = {};
    pendingDeletes.forEach((del) => {
      if (!del || !del.eventId) return;
      deletedGoogleIdSet[del.eventId] = true;
      try {
        const targetCal = (del.calendarId === lifeCal.getId()) ? lifeCal : workCal;
        const ev = targetCal.getEventById(del.eventId);
        if (ev) {
          ev.deleteEvent();
          stats.pushedDeleted++;
        }
      } catch (_) {}
    });

    // 4B. 从 Google Calendar 拉取近期日程 [-30天, +90天]
    const winStart = new Date(nowMs - SYNC_PAST_DAYS * 86400 * 1000);
    const winEnd = new Date(nowMs + SYNC_FUTURE_DAYS * 86400 * 1000);
    const calsToPull = sameCalendar ? [workCal] : [workCal, lifeCal];

    calsToPull.forEach((cal) => {
      const calId = cal.getId();
      const events = cal.getEvents(winStart, winEnd);
      events.forEach((ev) => {
        const evId = ev.getId();
        if (deletedGoogleIdSet[evId]) return;

        const tagLocalId = safeGetTag_(ev, 'worklife_id');
        if (tagLocalId && deletedIds[tagLocalId]) return;

        const parsed = parseGoogleEvent_(ev, calId, workCal.getId(), lifeCal.getId(), tz);
        const idx = tasks.findIndex((t) =>
          (t.googleEventId && t.googleEventId === evId) ||
          (tagLocalId && t.id === tagLocalId)
        );

        if (idx === -1) {
          tasks.push(Object.assign({
            id: tagLocalId || ('wl_g_' + Utilities.getUuid().slice(0, 10))
          }, parsed, {
            updatedAt: parsed.googleUpdated
          }));
          stats.pulledNew++;
        } else {
          const local = tasks[idx];
          if (parsed.googleUpdated > (local.updatedAt || 0) + 2500) {
            tasks[idx] = Object.assign({}, local, parsed, {
              updatedAt: parsed.googleUpdated
            });
            stats.pulledUpdated++;
          } else if (!local.googleEventId) {
            local.googleEventId = evId;
            local.googleCalendarId = calId;
          }
        }
      });
    });

    // 4C. 把本地有日期的新建/修改任务推送到 Google Calendar
    for (let i = 0; i < tasks.length; i++) {
      const t = tasks[i];
      if (!t.date) continue; // 未排期灵感箱保存在 Google Drive 云端，不打扰 Google 日历

      const targetCal = (t.domain === 'life') ? lifeCal : workCal;
      const targetCalId = targetCal.getId();
      const summary = buildEventSummary_(t, sameCalendar);
      const description = buildEventDescription_(t);

      if (!t.googleEventId) {
        const created = createCalendarEvent_(targetCal, t, summary, description);
        if (created) {
          tagCalendarEvent_(created, t);
          const gTime = created.getLastUpdated().getTime();
          tasks[i] = Object.assign({}, t, {
            googleEventId: created.getId(),
            googleCalendarId: targetCalId,
            googleUpdated: gTime,
            updatedAt: gTime
          });
          stats.pushedCreated++;
        }
      } else if ((t.updatedAt || 0) > (t.googleUpdated || 0) + 1500) {
        const oldCalId = t.googleCalendarId || targetCalId;
        const oldCal = (oldCalId === lifeCal.getId()) ? lifeCal : workCal;

        if (oldCalId !== targetCalId) {
          try {
            const oldEv = oldCal.getEventById(t.googleEventId);
            if (oldEv) oldEv.deleteEvent();
          } catch (_) {}
          const created = createCalendarEvent_(targetCal, t, summary, description);
          if (created) {
            tagCalendarEvent_(created, t);
            const gTime = created.getLastUpdated().getTime();
            tasks[i] = Object.assign({}, t, {
              googleEventId: created.getId(),
              googleCalendarId: targetCalId,
              googleUpdated: gTime,
              updatedAt: gTime
            });
            stats.pushedUpdated++;
          }
        } else {
          let ev = null;
          try { ev = targetCal.getEventById(t.googleEventId); } catch (_) {}
          if (ev) {
            updateCalendarEvent_(ev, t, summary, description);
            tagCalendarEvent_(ev, t);
            const gTime = ev.getLastUpdated().getTime();
            tasks[i] = Object.assign({}, t, {
              googleUpdated: gTime,
              updatedAt: gTime
            });
            stats.pushedUpdated++;
          } else {
            const created = createCalendarEvent_(targetCal, t, summary, description);
            if (created) {
              tagCalendarEvent_(created, t);
              const gTime = created.getLastUpdated().getTime();
              tasks[i] = Object.assign({}, t, {
                googleEventId: created.getId(),
                googleCalendarId: targetCalId,
                googleUpdated: gTime,
                updatedAt: gTime
              });
              stats.pushedCreated++;
            }
          }
        }
      }
    }

    // 5. 写回 Google Drive 全量快照（换设备一键恢复的核心）
    writeCloudState_({
      tasks: tasks,
      memos: memos,
      memoTimestamps: memoTimestamps,
      plans: plans,
      planTimestamps: planTimestamps,
      habits: habits,
      deletedIds: deletedIds,
      updatedAt: Date.now()
    });

    return {
      ok: true,
      tasks: tasks,
      memos: memos,
      memoTimestamps: memoTimestamps,
      plans: plans,
      planTimestamps: planTimestamps,
      habits: habits,
      deletedIds: deletedIds,
      stats: stats,
      serverTime: Date.now()
    };
  } finally {
    lock.releaseLock();
  }
}

// ============================================================================
// 辅助函数
// ============================================================================

function getTargetCalendar_(calName) {
  if (calName && String(calName).trim()) {
    const found = CalendarApp.getCalendarsByName(String(calName).trim());
    if (found && found.length > 0) return found[0];
  }
  return CalendarApp.getDefaultCalendar();
}

function readCloudState_() {
  const files = DriveApp.getFilesByName(CLOUD_FILE_NAME);
  if (!files.hasNext()) {
    return { tasks: [], memos: {}, memoTimestamps: {}, deletedIds: {} };
  }
  try {
    const txt = files.next().getBlob().getDataAsString('UTF-8');
    return JSON.parse(txt) || { tasks: [], memos: {}, memoTimestamps: {}, deletedIds: {} };
  } catch (_) {
    return { tasks: [], memos: {}, memoTimestamps: {}, deletedIds: {} };
  }
}

function writeCloudState_(obj) {
  const content = JSON.stringify(obj);
  const files = DriveApp.getFilesByName(CLOUD_FILE_NAME);
  if (files.hasNext()) {
    files.next().setContent(content);
  } else {
    DriveApp.createFile(CLOUD_FILE_NAME, content, MimeType.PLAIN_TEXT);
  }
}

function safeGetTag_(ev, key) {
  try {
    return ev.getTag(key) || '';
  } catch (_) {
    return '';
  }
}

function tagCalendarEvent_(ev, t) {
  try {
    ev.setTag('worklife_id', String(t.id || ''));
    ev.setTag('worklife_domain', String(t.domain || 'work'));
    ev.setTag('worklife_category', String(t.category || ''));
    ev.setTag('worklife_priority', String(t.priority || 'medium'));
    ev.setTag('worklife_slot', String(t.slot || 'allday'));
    ev.setTag('worklife_done', t.done ? '1' : '0');
  } catch (_) {}
}

function buildEventSummary_(t, includeDomainPrefix) {
  const donePrefix = t.done ? '✓ ' : '';
  const domPrefix = includeDomainPrefix ? (t.domain === 'life' ? '[生活] ' : '[工作] ') : '';
  return donePrefix + domPrefix + (t.title || '未命名事项');
}

function buildEventDescription_(t) {
  const parts = [];
  if (t.category) parts.push('标签：' + t.category);
  if (t.priority === 'high') parts.push('优先级：核心优先');
  if (t.note) parts.push(t.note);
  return parts.join('\n');
}

function parseDateParts_(dateStr, timeStr) {
  const parts = dateStr.split('-').map(Number);
  if (timeStr && timeStr.indexOf(':') !== -1) {
    const tp = timeStr.split(':').map(Number);
    const start = new Date(parts[0], parts[1] - 1, parts[2], tp[0], tp[1], 0);
    const end = new Date(start.getTime() + 60 * 60 * 1000);
    return { allDay: false, start: start, end: end };
  }
  const day = new Date(parts[0], parts[1] - 1, parts[2]);
  return { allDay: true, start: day, end: day };
}

function createCalendarEvent_(cal, t, summary, description) {
  const dt = parseDateParts_(t.date, t.time);
  if (dt.allDay) {
    return cal.createAllDayEvent(summary, dt.start, { description: description });
  }
  return cal.createEvent(summary, dt.start, dt.end, { description: description });
}

function updateCalendarEvent_(ev, t, summary, description) {
  ev.setTitle(summary);
  ev.setDescription(description);
  const dt = parseDateParts_(t.date, t.time);
  if (dt.allDay) {
    ev.setAllDayDate(dt.start);
  } else {
    ev.setTime(dt.start, dt.end);
  }
}

function inferSlot_(timeStr) {
  if (!timeStr) return 'allday';
  const h = parseInt(timeStr.split(':')[0], 10);
  if (isNaN(h)) return 'allday';
  if (h < 12) return 'morning';
  if (h < 18) return 'afternoon';
  return 'evening';
}

function parseGoogleEvent_(ev, calId, workCalId, lifeCalId, tz) {
  let summary = String(ev.getTitle() || '未命名日程').trim();
  const tagDone = safeGetTag_(ev, 'worklife_done');
  let done = tagDone === '1';

  if (/^[✓✔]\s*/.test(summary)) {
    done = true;
    summary = summary.replace(/^[✓✔]\s*/, '').trim();
  }

  let domain = safeGetTag_(ev, 'worklife_domain');
  if (!domain) {
    if (workCalId !== lifeCalId) {
      domain = (calId === lifeCalId) ? 'life' : 'work';
    } else if (/^\[生活\]/.test(summary)) {
      domain = 'life';
    } else {
      domain = 'work';
    }
  }

  const cleanTitle = summary.replace(/^\[(工作|生活)\]\s*/, '').trim() || '未命名日程';

  let dateStr = '';
  let timeStr = '';
  if (ev.isAllDayEvent()) {
    dateStr = Utilities.formatDate(ev.getAllDayStartDate(), tz, 'yyyy-MM-dd');
  } else {
    const startDt = ev.getStartTime();
    dateStr = Utilities.formatDate(startDt, tz, 'yyyy-MM-dd');
    timeStr = Utilities.formatDate(startDt, tz, 'HH:mm');
  }

  const tagSlot = safeGetTag_(ev, 'worklife_slot');
  const tagCat = safeGetTag_(ev, 'worklife_category');
  const tagPrio = safeGetTag_(ev, 'worklife_priority');

  let note = String(ev.getDescription() || '').trim();
  if (safeGetTag_(ev, 'worklife_id')) {
    note = note
      .split('\n')
      .filter((line) => line.indexOf('标签：') !== 0 && line.indexOf('优先级：') !== 0)
      .join('\n')
      .trim();
  }

  return {
    title: cleanTitle,
    domain: domain,
    category: tagCat || (domain === 'life' ? '生活日程' : '工作日程'),
    date: dateStr,
    time: timeStr,
    slot: tagSlot || inferSlot_(timeStr),
    priority: tagPrio || 'medium',
    done: done,
    note: note,
    googleEventId: ev.getId(),
    googleCalendarId: calId,
    googleUpdated: ev.getLastUpdated().getTime()
  };
}
