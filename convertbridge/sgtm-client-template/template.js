// ConvertBridge sGTM Client
// Accepts JSON event payloads on a configurable path, builds an Event Data
// object and hands it off to whatever tags are listening.
//
// Why a custom client instead of the default GA4 one? Because we need to
// ingest payloads from multiple sources (browser, CRM webhooks, call tracking)
// that don't speak the gtag.js protocol.

var claimRequest       = require('claimRequest');
var getRequestBody     = require('getRequestBody');
var getRequestHeader   = require('getRequestHeader');
var getRequestMethod   = require('getRequestMethod');
var getRequestPath     = require('getRequestPath');
var returnResponse     = require('returnResponse');
var runContainer       = require('runContainer');
var setResponseBody    = require('setResponseBody');
var setResponseHeader  = require('setResponseHeader');
var setResponseStatus  = require('setResponseStatus');
var JSON               = require('JSON');
var logToConsole       = require('logToConsole');
var getTimestampMillis = require('getTimestampMillis');
var sha256Sync         = require('sha256Sync');
var makeString         = require('makeString');
var getType            = require('getType');

// `data` is injected by GTM with values from the template fields UI
var PATH          = data.acceptedPath || '/collect';
var SECRET        = data.apiSecret || '';
var CORS_ENABLED  = data.enableCors !== false;
var ORIGINS       = data.allowedOrigins || '';
var LOGLVL        = data.logLevel || 'error';

// Allowlisted event names. Anything not here gets rejected at the gate.
// Keep this tight — if a new event type shows up, add it explicitly.
var KNOWN_EVENTS = [
  'page_view', 'purchase', 'add_to_cart', 'remove_from_cart',
  'begin_checkout', 'view_item', 'view_item_list',
  'sign_up', 'login', 'generate_lead', 'form_submit',
  'scroll', 'click', 'search', 'select_content', 'select_item',
  'add_payment_info', 'add_shipping_info',
  'video_start', 'video_progress', 'video_complete', 'file_download',
  // offline / backend events from the proxy service
  'offline_purchase', 'crm_lead_converted',
  'call_conversion', 'subscription_renewed'
];

function _log(lvl, msg, extra) {
  if (LOGLVL === 'none') return;
  if (LOGLVL === 'error' && lvl !== 'error') return;
  var out = '[CB] ' + lvl + ': ' + msg;
  if (extra !== undefined) out += ' | ' + makeString(extra);
  logToConsole(out);
}

function checkAuth() {
  if (!SECRET) return true; // no secret = dev mode, wide open
  var hdr = getRequestHeader('x-cb-key');
  if (!hdr) return false;
  // compare hashes to avoid timing side-channel
  return sha256Sync(hdr) === sha256Sync(SECRET);
}

function isKnownEvent(name) {
  if (!name || getType(name) !== 'string') return false;
  for (var i = 0; i < KNOWN_EVENTS.length; i++) {
    if (KNOWN_EVENTS[i] === name) return true;
  }
  return false;
}

function clean(val, max) {
  if (getType(val) !== 'string') return undefined;
  max = max || 500;
  if (val.length > max) return val.substring(0, max);
  return val;
}

function parseItems(raw) {
  if (getType(raw) !== 'array') return [];
  var out = [];
  var cap = raw.length > 200 ? 200 : raw.length; // hard cap, nobody has 200 items in a cart... right?
  for (var i = 0; i < cap; i++) {
    var it = raw[i];
    if (getType(it) !== 'object') continue;
    out.push({
      item_id: clean(it.item_id, 100),
      item_name: clean(it.item_name, 200),
      item_brand: clean(it.item_brand, 200),
      item_category: clean(it.item_category, 200),
      price: getType(it.price) === 'number' ? it.price : undefined,
      quantity: getType(it.quantity) === 'number' ? it.quantity : 1,
      item_variant: clean(it.item_variant, 200),
      coupon: clean(it.coupon, 100)
    });
  }
  return out;
}

function applyCors(origin) {
  if (!CORS_ENABLED) return true;

  if (ORIGINS) {
    var parts = ORIGINS.split(',');
    var ok = false;
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].trim() === origin) { ok = true; break; }
    }
    if (!ok) return false;
  }

  setResponseHeader('Access-Control-Allow-Origin', origin || '*');
  setResponseHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  setResponseHeader('Access-Control-Allow-Headers', 'Content-Type, x-cb-key');
  setResponseHeader('Access-Control-Max-Age', '86400');
  return true;
}

function respond(code, body) {
  setResponseStatus(code);
  setResponseHeader('Content-Type', 'application/json');
  setResponseHeader('X-Content-Type-Options', 'nosniff');
  setResponseHeader('Cache-Control', 'no-store');
  setResponseBody(JSON.stringify(body));
  returnResponse();
}

// --- main ---

var method = getRequestMethod();
var path   = getRequestPath();
var origin = getRequestHeader('origin');

// preflight
if (method === 'OPTIONS' && path === PATH) {
  claimRequest();
  if (!applyCors(origin)) { respond(403, {error: 'origin_rejected'}); return; }
  setResponseStatus(204);
  returnResponse();
  return;
}

// only handle POST to our path, let everything else pass through
if (method !== 'POST' || path !== PATH) return;

claimRequest();

if (!applyCors(origin)) { respond(403, {error: 'origin_rejected'}); return; }
if (!checkAuth()) { respond(401, {error: 'unauthorized'}); return; }

var raw = getRequestBody();
if (!raw) { respond(400, {error: 'empty_body'}); return; }

// content-type guard
var ct = getRequestHeader('content-type') || '';
if (ct.indexOf('application/json') === -1) {
  respond(415, {error: 'content_type_must_be_json'});
  return;
}

// body size sanity check (~512 KB limit)
if (raw.length > 524288) {
  respond(413, {error: 'payload_too_large'});
  return;
}

var payload = JSON.parse(raw);
if (!payload || getType(payload) !== 'object') {
  respond(400, {error: 'invalid_json'});
  return;
}

if (!isKnownEvent(payload.event_name)) {
  _log('error', 'rejected unknown event', payload.event_name);
  respond(400, {error: 'unknown_event'});
  return;
}

// extract ip from proxy chain, take only the first (client) address
var xff = getRequestHeader('x-forwarded-for');
var clientIp;
if (xff) {
  var parts = xff.split(',');
  clientIp = parts[0].trim();
  // basic ipv4 sanity — not bulletproof but catches garbage
  if (clientIp.length > 45) clientIp = undefined;
}

var ud = payload.user_data || {};
var hasUd = getType(payload.user_data) === 'object';

var eventData = {
  event_name: payload.event_name,

  client_id: clean(payload.client_id, 150),
  user_id: clean(payload.user_id, 150),

  page_location: clean(payload.page_url, 2000),
  page_title: clean(payload.page_title, 500),
  page_referrer: clean(payload.page_referrer, 2000),

  user_agent: getRequestHeader('user-agent'),
  ip_override: clientIp,

  // consent passthrough — tags decide what to do with these
  'x-ga-gcs': payload.consent ? payload.consent.analytics : undefined,
  consent_marketing: payload.consent ? payload.consent.marketing : undefined,
  consent_analytics: payload.consent ? payload.consent.analytics : undefined,

  // ecommerce
  currency: clean(payload.currency, 3),
  value: getType(payload.value) === 'number' ? payload.value : undefined,
  transaction_id: clean(payload.transaction_id, 100),
  items: parseItems(payload.items),

  // user data — downstream tags handle hashing
  user_data: hasUd ? {
    email_address: clean(ud.email_address, 128),
    phone_number: clean(ud.phone_number, 128),
    address: {
      first_name: clean(ud.first_name, 100),
      last_name: clean(ud.last_name, 100),
      city: clean(ud.city, 100),
      region: clean(ud.region, 100),
      postal_code: clean(ud.postal_code, 20),
      country: clean(ud.country, 2)
    }
  } : undefined,

  // internal metadata
  'x-cb-source': payload.source || 'browser',
  'x-cb-ts': payload.timestamp || getTimestampMillis(),
  'x-cb-v': '1.0.0'
};

_log('debug', eventData.event_name + ' from ' + eventData['x-cb-source']);

runContainer(eventData, function() {
  respond(200, {
    status: 'ok',
    event: eventData.event_name,
    ts: eventData['x-cb-ts']
  });
});
