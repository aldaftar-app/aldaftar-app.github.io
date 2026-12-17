/*
 * صفحة حساب الزبون من رابط المحل:  /h/#<سرّ القراءة>.<الختم>
 * ─────────────────────────────────────────────────────────────────────
 * • عند الفتح: link_page — اسم المحل والاسم الظاهر فقط، لا يكتب شيئاً.
 * • بعد كبسة «اعرض حسابي»: link_page_open — الرصيد والعمليّات (تاريخ ونوع
 *   ومبلغ، بلا ملاحظات)، ويسجّل «فتح صفحته» عند التاجر مرّة واحدة.
 * • الختم (للربط بالتطبيق) يُحذف من خانة العنوان فوراً ويبقى في ذاكرة
 *   التبويب فقط، ليمرّ إلى التطبيق عبر زرّ «عندي التطبيق». سرّ القراءة
 *   يبقى في العنوان: إعادة التحميل و«افتح في Chrome» والإشارة المرجعيّة
 *   كلّها تعمل.
 * • كلّ نصّ من الخادم يدخل الصفحة بـ textContent — لا innerHTML أبداً.
 * • ES5 و XMLHttpRequest عمداً: جوّالات قديمة ومتصفّحات بسيطة.
 */
(function () {
  'use strict';

  var API = 'https://rpubguebobjdtudwyoky.supabase.co';
  // مفتاح anon العامّ — منشور في التطبيق وفي reset.html أصلاً، ولا يأذن بشيء
  // وحده: الصفحة لا تصل إلّا لدالّتَي link_page و link_page_open.
  var KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJwdWJndWVib2JqZHR1ZHd5b2t5Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzcwNTQyMDEsImV4cCI6MjA5MjYzMDIwMX0.N2tAcvB7IejOpCF8h1szM92mMvRErBMJ6oRXzvNxuAQ';
  var PKG = 'com.daftrapp.daftr';
  var APP_LINK_HOST = 'aldaftar-app.github.io';
  var SECRET = /^[A-Za-z0-9_-]{22,64}$/;
  var FIRST_ROWS = 20;
  var REFRESH_AFTER_MS = 2 * 60 * 1000;

  var CUR = { SYP: 'ل.س', USD: '$', SAR: 'ر.س', AED: 'د.إ', IQD: 'ع.د', TRY: '₺', EGP: 'ج.م', JOD: 'د.أ',
              LBP: 'ل.ل', QAR: 'ر.ق', KWD: 'د.ك', EUR: '€', GBP: '£', YER: 'ر.ي',
              LYD: 'د.ل', DZD: 'د.ج', SDG: 'ج.س', MAD: 'د.م', TND: 'د.ت', OMR: 'ر.ع', BHD: 'د.ب',
              MRU: 'أ.م', ILS: '₪' };
  var DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  var MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول',
                'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
  // cancel = صفّ دفعة من فاتورة (إلغاؤها أو مرتجع منها) — مو مصاري دفعها الزبون
  var KIND = { debt: 'دين', payment: 'دفعة', cancel: 'إلغاء أو مرتجع' };

  var view = '', stamp = '', fetchedAt = 0, account = null, busy = false, tick = null;

  function $(id) { return document.getElementById(id); }
  function setText(id, s) { $(id).textContent = s == null ? '' : String(s); }
  function showOnly(id) {
    var all = ['s-load', 's-hello', 's-acct', 's-dead', 's-net'];
    for (var i = 0; i < all.length; i++) $(all[i]).hidden = all[i] !== id;
  }
  function ssGet(k) { try { return window.sessionStorage.getItem(k); } catch (e) { return null; } }
  function ssSet(k, v) { try { window.sessionStorage.setItem(k, v); } catch (e) { /* وضع خاصّ */ } }

  // ── الرابط ───────────────────────────────────────────────────────────
  function readHash() {
    var h = (window.location.hash || '').replace(/^#/, '');
    try { h = decodeURIComponent(h); } catch (e) { /* يبقى كما هو */ }
    var parts = h.replace(/\s+/g, '').split('.');
    var v = parts[0] || '', s = parts[1] || '';
    if (!SECRET.test(v)) return false;
    view = v;
    if (SECRET.test(s)) {
      stamp = s;
      ssSet('daftar_stamp_' + v, s);
      // الختم يخرج من خانة العنوان (نسخ الرابط أو مشاركته لا يحمله)
      if (window.history && window.history.replaceState) {
        try { window.history.replaceState(null, '', window.location.pathname + window.location.search + '#' + v); } catch (e) { /* لا بأس */ }
      }
    } else {
      stamp = ssGet('daftar_stamp_' + v) || '';
    }
    return true;
  }

  // ── الخادم ───────────────────────────────────────────────────────────
  // cb(err, data): err = 'net' (ما في نت أو الخادم ما ردّ) — والرابط الميّت
  // ليس خطأ: الخادم يردّ {"ok": false} للمجهول والمنتهي والموقوف والمبدَّل.
  function rpc(fn, cb) {
    var x = new XMLHttpRequest(), done = false;
    function finish(err, data) { if (!done) { done = true; cb(err, data); } }
    x.open('POST', API + '/rest/v1/rpc/' + fn, true);
    x.setRequestHeader('apikey', KEY);
    x.setRequestHeader('Authorization', 'Bearer ' + KEY);
    x.setRequestHeader('Content-Type', 'application/json');
    x.timeout = 25000;
    x.onload = function () {
      if (x.status < 200 || x.status >= 300) return finish('net');
      var d = null;
      try { d = JSON.parse(x.responseText); } catch (e) { return finish('net'); }
      if (!d || typeof d !== 'object') return finish('net');
      finish(null, d);
    };
    x.onerror = function () { finish('net'); };
    x.ontimeout = function () { finish('net'); };
    x.send(JSON.stringify({ p_view: view }));
  }

  // ── التنسيق ──────────────────────────────────────────────────────────
  function money(v) {
    var a = Math.abs(Number(v) || 0);
    if (a < 0.005) return '0';
    var s = (Math.round(a * 100) / 100).toFixed(2).replace(/\.00$/, '');
    var p = s.split('.');
    return p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (p[1] ? '.' + p[1] : '');
  }
  function amountNode(v, code) {
    var box = document.createElement('span');
    var n = document.createElement('span');
    n.className = 'n'; n.setAttribute('dir', 'ltr'); n.textContent = money(v);
    var c = document.createElement('span');
    c.className = 'cur'; c.textContent = CUR[code] || code || '';
    box.appendChild(n); box.appendChild(c);
    return box;
  }
  function parseTime(s) {
    // ‎2026-12-02T10:15:30.123456+00:00 — بعض المتصفّحات لا تقبل أكثر من 3 خانات
    var t = Date.parse(String(s || '').replace(/(\.\d{3})\d+/, '$1'));
    return isNaN(t) ? null : new Date(t);
  }
  function dateText(d) {
    var h = d.getHours(), m = d.getMinutes();
    var time = ((h % 12) || 12) + ':' + (m < 10 ? '0' : '') + m + (h < 12 ? ' ص' : ' م');
    var s = DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()];
    if (d.getFullYear() !== new Date().getFullYear()) s += ' ' + d.getFullYear();
    return s + ' · ' + time;
  }
  function plural(n, one, two, few, many) {
    if (n === 1) return one;
    if (n === 2) return two;
    return n + ' ' + (n <= 10 ? few : many);
  }
  function agoText(ms) {
    var min = Math.floor(ms / 60000);
    if (min < 1) return 'الآن';
    if (min < 60) return 'منذ ' + plural(min, 'دقيقة', 'دقيقتين', 'دقائق', 'دقيقة');
    var hr = Math.floor(min / 60);
    if (hr < 24) return 'منذ ' + plural(hr, 'ساعة', 'ساعتين', 'ساعات', 'ساعة');
    return dateText(new Date(Date.now() - ms));
  }
  function firstLetter(s) {
    var t = String(s || '').replace(/^\s*(محل|محلّ|متجر|بقالية|بقاليّة|سوبر ماركت|ماركت)\s+/, '');
    t = t.replace(/^\s*ال(?=\S{2,})/, '');
    return t.charAt(0) || 'د';
  }

  // ── الشاشات ──────────────────────────────────────────────────────────
  // اسم الأيقونة إذا حطّ الزبون الصفحة عالشاشة الرئيسية بالآيفون: اسم المحل،
  // مشان إذا عنده أكتر من محل ما تطلع كلّ الأيقونات «الدفتر»
  function setHomeName(shop) {
    var m = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (m && shop) m.setAttribute('content', String(shop).slice(0, 30));
  }

  function renderHello(d) {
    setHomeName(d.shop_name);
    setText('h-name', d.display_name);
    setText('h-shop', d.shop_name);
    setText('h-av', firstLetter(d.shop_name));
    $('h-err').hidden = true;
    showOnly('s-hello');
  }

  function renderAccount(d) {
    account = d;
    setHomeName(d.shop_name);
    setText('a-shop', d.shop_name);
    setText('a-name', d.display_name);
    setText('a-av', firstLetter(d.shop_name));

    var bal = Number(d.balance) || 0, box = $('a-bal'), amt = $('a-bal-amt');
    amt.textContent = '';
    if (Math.abs(bal) < 0.005) {
      box.className = 'bal zero';
      setText('a-bal-label', '');
      amt.textContent = 'حسابك مسدّد، لا دين عليك';
    } else if (bal > 0) {
      box.className = 'bal owe';
      setText('a-bal-label', 'عليك');
      amt.appendChild(amountNode(bal, d.currency));
    } else {
      box.className = 'bal credit';
      setText('a-bal-label', 'لك عند المتجر');
      amt.appendChild(amountNode(bal, d.currency));
    }

    renderRows(FIRST_ROWS);

    // الأزرار حسب الجهاز: أندرويد = نزّل + عندي التطبيق، آيفون = شرح «حطّها
    // عالشاشة الرئيسية» بدل التنزيل (ما في تنزيل من موقع عالآيفون)، كمبيوتر = نزّل
    var ua = navigator.userAgent || '';
    var android = /Android/i.test(ua);
    // iPad الحديث يقدّم نفسه «Mac» — نعرفه من اللمس، بشرط ألّا يكون أندرويد
    var ios = !android && (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1));
    $('l-dl').hidden = ios;
    $('l-ios').hidden = !ios;
    var app = $('l-app');
    app.hidden = !android;
    if (android) {
      // بكبسة إنسان فقط. التطبيق وحده يستقبله (package)؛ وإن لم يكن مثبّتاً
      // أو كان قديماً بلا الميزة، يفتح المتصفّح صفحة التنزيل.
      // العنوان داخل الـ intent هو العنوان الذي يعرفه التطبيق المثبَّت، لا عنوان
      // الصفحة: النسخة 2.0.0 مسجَّلة على aldaftar-app.github.io وحده (AndroidManifest
      // و kLinkHost)، والموقع انتقل إلى al-daftar.com في 17-12-2026. لو بُني من
      // عنوان الصفحة لما وجد أندرويد مَن يستقبله ولذهب الزبون إلى صفحة التنزيل
      // وتطبيقه مثبَّت. النسخ التالية تقبل العنوانين، فالقديم يصلح للجميع.
      var loc = window.location;
      var data = APP_LINK_HOST + '/h/?k=' + view + (stamp ? '.' + stamp : '');
      app.href = 'intent://' + data + '#Intent;scheme=https' +
                 ';package=' + PKG + ';S.browser_fallback_url=' + encodeURIComponent(loc.origin + '/#download') + ';end';
    }
    var wa = $('l-wa');
    if (d.shop_whatsapp && /^[1-9][0-9]{7,14}$/.test(String(d.shop_whatsapp))) {
      wa.href = 'https://wa.me/' + d.shop_whatsapp;
      wa.hidden = false;
    } else {
      wa.hidden = true;
    }

    fetchedAt = Date.now();
    updateAgo();
    if (!tick) tick = window.setInterval(updateAgo, 30000);
    showOnly('s-acct');
  }

  function renderRows(limit) {
    var d = account, list = $('a-list'), rows = d.entries || [];
    list.textContent = '';
    var n = Math.min(limit, rows.length);
    for (var i = 0; i < n; i++) {
      var r = rows[i], kind = KIND[r.kind] ? r.kind : 'payment';
      var li = document.createElement('li');
      var left = document.createElement('div');
      var k = document.createElement('span');
      k.className = 'k ' + kind; k.textContent = KIND[kind];
      left.appendChild(k);
      var when = parseTime(r.at);
      if (when) {
        var dt = document.createElement('span');
        dt.className = 'd'; dt.textContent = dateText(when);
        left.appendChild(dt);
      }
      var a = document.createElement('span');
      a.className = 'amt k ' + kind;
      a.appendChild(amountNode(r.amount, d.currency));
      li.appendChild(left); li.appendChild(a);
      list.appendChild(li);
    }
    $('a-empty').hidden = rows.length > 0;
    $('b-more').hidden = n >= rows.length;
    var older = (Number(d.entries_total) || 0) - rows.length;
    var o = $('a-older');
    o.hidden = !(older > 0 && n >= rows.length);
    if (!o.hidden) o.textContent = 'وتوجد ' + plural(older, 'عملية أقدم', 'عمليتان أقدم', 'عمليات أقدم', 'عملية أقدم') + '، وكل العمليات تظهر في التطبيق.';
  }

  function updateAgo() {
    if (fetchedAt) setText('a-upd', 'آخر تحديث: ' + agoText(Date.now() - fetchedAt));
  }

  // ── الحركة ───────────────────────────────────────────────────────────
  function start() {
    showOnly('s-load');
    rpc('link_page', function (err, d) {
      if (err) return showOnly('s-net');
      if (d.ok !== true) return showOnly('s-dead');
      // نفس التبويب كبس «اعرض حسابي» من قبل: لا داعي للسؤال مرّة ثانية
      if (ssGet('daftar_open_' + view) === '1') return openAccount(true, d);
      renderHello(d);
    });
  }

  function openAccount(fromReload, hello) {
    if (busy) return;
    busy = true;
    var btn = $('b-show');
    btn.disabled = true; btn.textContent = 'لحظة…';
    $('h-err').hidden = true;
    rpc('link_page_open', function (err, d) {
      busy = false;
      btn.disabled = false; btn.textContent = 'اعرض حسابي';
      if (err) {
        if (fromReload && hello) { renderHello(hello); }
        $('h-err').hidden = false;
        return;
      }
      if (d.ok !== true) return showOnly('s-dead');
      ssSet('daftar_open_' + view, '1');
      renderAccount(d);
    });
  }

  // رجع للتبويب بعد دقيقتين أو أكثر: حدّث بصمت (وإذا انوقف الرابط، بيبيّن)
  function onVisible() {
    if (document.hidden || !account || busy || Date.now() - fetchedAt < REFRESH_AFTER_MS) return;
    busy = true;
    rpc('link_page_open', function (err, d) {
      busy = false;
      if (err) return;
      if (d.ok !== true) { account = null; return showOnly('s-dead'); }
      renderAccount(d);
    });
  }

  function init() {
    document.documentElement.className = '';
    if (window.top !== window.self) { showOnly(''); return; }   // لا تُعرض داخل إطار
    $('b-show').onclick = function () { openAccount(false); };
    $('b-retry').onclick = start;
    $('b-more').onclick = function () { renderRows(1e9); };
    document.addEventListener('visibilitychange', onVisible);
    // رابط تاني انفتح بنفس التبويب
    window.addEventListener('hashchange', function () {
      account = null; view = ''; stamp = '';
      if (!readHash()) return showOnly('s-dead');
      start();
    });
    if (!readHash()) return showOnly('s-dead');
    start();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
