// ConvertBridge — Meta Conversions API tag
//
// Reads event data from the container, maps it to Meta's schema,
// and ships it off to the CAPI endpoint. Handles deduplication
// so we don't double-count when the browser pixel also fires.

var getAllEventData     = require('getAllEventData');
var sendHttpRequest    = require('sendHttpRequest');
var JSON               = require('JSON');
var sha256Sync         = require('sha256Sync');
var logToConsole       = require('logToConsole');
var getTimestampMillis = require('getTimestampMillis');
var makeString         = require('makeString');
var makeNumber         = require('makeNumber');
var getType            = require('getType');

var PIXEL   = data.pixelId;
var TOKEN   = data.accessToken;
var TESTCODE = data.testEventCode || '';
var API_VER  = data.apiVersion || 'v21.0';
var LOGLVL   = data.logLevel || 'error';

// maps our internal event names → Meta's naming convention
var EVENT_MAP = {
  'page_view':       'PageView',
  'purchase':        'Purchase',
  'add_to_cart':     'AddToCart',
  'begin_checkout':  'InitiateCheckout',
  'view_item':       'ViewContent',
  'generate_lead':   'Lead',
  'sign_up':         'CompleteRegistration',
  'search':          'Search',
  'add_payment_info':'AddPaymentInfo',
  'add_to_wishlist': 'AddToWishlist',
  'offline_purchase':    'Purchase',
  'crm_lead_converted':  'Lead',
  'call_conversion':     'Lead',
  'subscription_renewed':'Subscribe'
};

function _log(lvl, msg, extra) {
  if (LOGLVL === 'none') return;
  if (LOGLVL === 'error' && lvl !== 'error') return;
  var out = '[CB-Meta] ' + lvl + ': ' + msg;
  if (extra !== undefined) out += ' | ' + makeString(extra);
  logToConsole(out);
}

// Meta wants everything lowercase, trimmed, sha256'd.
// If the value already looks like a hash (64 hex chars), skip re-hashing.
function hashVal(v) {
  if (!v || getType(v) !== 'string') return undefined;
  if (v.length === 64 && v.indexOf(' ') === -1) return v; // already hashed, probably
  return sha256Sync(v.toLowerCase().trim());
}

function buildUserData(ev) {
  var ud = ev.user_data || {};
  var addr = ud.address || {};
  var result = {};

  if (ud.email_address) result.em = [hashVal(ud.email_address)];
  if (ud.phone_number)  result.ph = [hashVal(ud.phone_number)];
  if (addr.first_name)  result.fn = [hashVal(addr.first_name)];
  if (addr.last_name)   result.ln = [hashVal(addr.last_name)];
  if (addr.city)        result.ct = [hashVal(addr.city)];
  if (addr.region)      result.st = [hashVal(addr.region)];
  if (addr.postal_code) result.zp = [hashVal(addr.postal_code)];
  if (addr.country)     result.country = [hashVal(addr.country)];

  if (ev.client_id)  result.external_id = [sha256Sync(ev.client_id)];
  if (ev.fbc)        result.fbc = ev.fbc;
  if (ev.fbp)        result.fbp = ev.fbp;
  if (ev.ip_override) result.client_ip_address = ev.ip_override;
  if (ev.user_agent)  result.client_user_agent = ev.user_agent;

  return result;
}

function buildCustomData(ev) {
  var cd = {};
  if (ev.currency) cd.currency = ev.currency;
  if (ev.value !== undefined) cd.value = makeNumber(ev.value);
  if (ev.transaction_id) cd.order_id = ev.transaction_id;

  if (ev.items && ev.items.length > 0) {
    var contents = [];
    var ids = [];
    for (var i = 0; i < ev.items.length; i++) {
      contents.push({
        id: ev.items[i].item_id,
        quantity: ev.items[i].quantity || 1,
        item_price: ev.items[i].price
      });
      if (ev.items[i].item_id) ids.push(ev.items[i].item_id);
    }
    cd.contents = contents;
    cd.content_ids = ids;
    cd.content_type = 'product';
    cd.num_items = ev.items.length;
  }
  return cd;
}

// --- main ---

var ev = getAllEventData();
var evName = ev.event_name;

// respect consent — don't fire if marketing isn't granted
if (ev.consent_marketing === 'denied') {
  _log('debug', 'skipped, no marketing consent');
  data.gtmOnSuccess();
  return;
}

var metaName = EVENT_MAP[evName];
if (!metaName) {
  _log('debug', 'unmapped event: ' + evName);
  data.gtmOnSuccess();
  return;
}

if (!PIXEL || !TOKEN) {
  _log('error', 'pixel_id or access_token not configured');
  data.gtmOnFailure();
  return;
}

var ts = Math.round((ev['x-cb-ts'] || getTimestampMillis()) / 1000);

// dedupe key: use transaction_id for purchases, otherwise hash a combo
var dedupe;
if (ev.transaction_id) {
  dedupe = ev.transaction_id;
} else if (ev.client_id) {
  dedupe = sha256Sync(ev.client_id + evName + makeString(ts)).substring(0, 36);
}

var eventPayload = {
  event_name: metaName,
  event_time: ts,
  event_source_url: ev.page_location,
  action_source: ev['x-cb-source'] === 'browser' ? 'website' : 'system_generated',
  user_data: buildUserData(ev),
  custom_data: buildCustomData(ev),
  event_id: dedupe
};

var body = { data: [eventPayload] };
if (TESTCODE) body.test_event_code = TESTCODE;

var url = 'https://graph.facebook.com/' + API_VER + '/' + PIXEL + '/events?access_token=' + TOKEN;

_log('debug', 'sending ' + metaName + (dedupe ? ' dedupe=' + dedupe : ''));

sendHttpRequest(url, {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  timeout: 5000
}, JSON.stringify(body)).then(function(res) {
  if (res.statusCode >= 200 && res.statusCode < 300) {
    data.gtmOnSuccess();
    return;
  }

  _log('error', 'meta returned ' + res.statusCode, res.body);

  // retry once on 5xx — meta's infra hiccups sometimes
  if (res.statusCode >= 500) {
    sendHttpRequest(url, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      timeout: 5000
    }, JSON.stringify(body)).then(function(retry) {
      if (retry.statusCode >= 200 && retry.statusCode < 300) {
        data.gtmOnSuccess();
      } else {
        data.gtmOnFailure();
      }
    });
  } else {
    data.gtmOnFailure();
  }
});
