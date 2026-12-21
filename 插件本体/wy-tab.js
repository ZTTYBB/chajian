// 网易云音乐 标签精简脚本 (Surge / Loon 共用)
// 顶部标签只保留「推荐」;底部标签去掉「关注」。
// 接口返回为 AES-128-ECB 加密(可能内含 gzip),解密过滤后重新加密返回。
// 任何一步失败都原样返回,不影响 App 正常使用。

(function () {
  var KEY = "e82ckenh8dichen8";

  // ---------- AES-128 (ECB) 纯 JS 实现 ----------
  var SBOX = [], INV_SBOX = [], RCON = [1,2,4,8,16,32,64,128,27,54];
  (function buildSbox() {
    var p = 1, q = 1;
    do {
      p = p ^ ((p << 1) & 0xff) ^ (p & 0x80 ? 0x1b : 0);
      q ^= (q << 1) & 0xff; q ^= (q << 2) & 0xff; q ^= (q << 4) & 0xff;
      q &= 0xff;
      if (q & 0x80) q ^= 0x09;
      var xformed = q ^ ((q << 1) | (q >> 7)) ^ ((q << 2) | (q >> 6)) ^
                    ((q << 3) | (q >> 5)) ^ ((q << 4) | (q >> 4));
      SBOX[p] = (xformed ^ 0x63) & 0xff;
    } while (p !== 1);
    SBOX[0] = 0x63;
    for (var i = 0; i < 256; i++) INV_SBOX[SBOX[i]] = i;
  })();

  function expandKey(keyBytes) {
    var w = keyBytes.slice();
    for (var i = 4; i < 44; i++) {
      var t = w.slice((i - 1) * 4, i * 4);
      if (i % 4 === 0) {
        t = [SBOX[t[1]] ^ RCON[i / 4 - 1], SBOX[t[2]], SBOX[t[3]], SBOX[t[0]]];
      }
      for (var j = 0; j < 4; j++) w.push(w[(i - 4) * 4 + j] ^ t[j]);
    }
    return w;
  }
  function xtime(a) { return ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff; }
  function mul(a, b) {
    var r = 0;
    while (b) { if (b & 1) r ^= a; a = xtime(a); b >>= 1; }
    return r;
  }
  function addRoundKey(s, w, round) {
    for (var i = 0; i < 16; i++) s[i] ^= w[round * 16 + i];
  }
  function encryptBlock(block, w) {
    var s = block.slice();
    addRoundKey(s, w, 0);
    for (var round = 1; round <= 10; round++) {
      for (var i = 0; i < 16; i++) s[i] = SBOX[s[i]];
      var t = s.slice();
      for (var c = 0; c < 4; c++)
        for (var r = 0; r < 4; r++)
          s[c * 4 + r] = t[((c + r) % 4) * 4 + r];
      if (round < 10) {
        for (var c2 = 0; c2 < 4; c2++) {
          var a = s.slice(c2 * 4, c2 * 4 + 4);
          s[c2 * 4]     = mul(a[0],2) ^ mul(a[1],3) ^ a[2] ^ a[3];
          s[c2 * 4 + 1] = a[0] ^ mul(a[1],2) ^ mul(a[2],3) ^ a[3];
          s[c2 * 4 + 2] = a[0] ^ a[1] ^ mul(a[2],2) ^ mul(a[3],3);
          s[c2 * 4 + 3] = mul(a[0],3) ^ a[1] ^ a[2] ^ mul(a[3],2);
        }
      }
      addRoundKey(s, w, round);
    }
    return s;
  }
  function decryptBlock(block, w) {
    var s = block.slice();
    addRoundKey(s, w, 10);
    for (var round = 9; round >= 0; round--) {
      var t = s.slice();
      for (var c = 0; c < 4; c++)
        for (var r = 0; r < 4; r++)
          s[c * 4 + r] = t[((c - r + 4) % 4) * 4 + r];
      for (var i = 0; i < 16; i++) s[i] = INV_SBOX[s[i]];
      addRoundKey(s, w, round);
      if (round > 0) {
        for (var c2 = 0; c2 < 4; c2++) {
          var a = s.slice(c2 * 4, c2 * 4 + 4);
          s[c2 * 4]     = mul(a[0],14) ^ mul(a[1],11) ^ mul(a[2],13) ^ mul(a[3],9);
          s[c2 * 4 + 1] = mul(a[0],9) ^ mul(a[1],14) ^ mul(a[2],11) ^ mul(a[3],13);
          s[c2 * 4 + 2] = mul(a[0],13) ^ mul(a[1],9) ^ mul(a[2],14) ^ mul(a[3],11);
          s[c2 * 4 + 3] = mul(a[0],11) ^ mul(a[1],13) ^ mul(a[2],9) ^ mul(a[3],14);
        }
      }
    }
    return s;
  }
  var W = expandKey(Array.prototype.map.call(KEY, function (ch) { return ch.charCodeAt(0); }));

  function aesDecrypt(bytes) {
    var out = [];
    for (var i = 0; i + 16 <= bytes.length; i += 16)
      out = out.concat(decryptBlock(bytes.slice(i, i + 16), W));
    var pad = out[out.length - 1];
    if (pad > 0 && pad <= 16) out = out.slice(0, out.length - pad);
    return out;
  }
  function aesEncrypt(bytes) {
    var pad = 16 - (bytes.length % 16);
    var data = bytes.slice();
    for (var i = 0; i < pad; i++) data.push(pad);
    var out = [];
    for (var j = 0; j < data.length; j += 16)
      out = out.concat(encryptBlock(data.slice(j, j + 16), W));
    return out;
  }

  // ---------- 字节 / 文本 / gzip ----------
  function toBytes(body) {
    if (!body) return null;
    if (body instanceof Uint8Array) return Array.prototype.slice.call(body);
    if (typeof body === "string") {
      var arr = [];
      for (var i = 0; i < body.length; i++) arr.push(body.charCodeAt(i) & 0xff);
      return arr;
    }
    if (body.length !== undefined) return Array.prototype.slice.call(body);
    return null;
  }
  function utf8Decode(bytes) {
    var s = "";
    for (var i = 0; i < bytes.length;) {
      var c = bytes[i++];
      if (c < 0x80) s += String.fromCharCode(c);
      else if (c < 0xe0) s += String.fromCharCode(((c & 0x1f) << 6) | (bytes[i++] & 0x3f));
      else if (c < 0xf0) s += String.fromCharCode(((c & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
      else {
        var cp = ((c & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
        cp -= 0x10000;
        s += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
      }
    }
    return s;
  }
  function utf8Encode(str) {
    var bytes = [];
    for (var i = 0; i < str.length; i++) {
      var c = str.charCodeAt(i);
      if (c < 0x80) bytes.push(c);
      else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else if (c >= 0xd800 && c < 0xdc00 && i + 1 < str.length) {
        var cp = 0x10000 + ((c - 0xd800) << 10) + (str.charCodeAt(++i) - 0xdc00);
        bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
      } else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return bytes;
  }
  function isGzip(bytes) { return bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b; }
  function ungzip(bytes) {
    try {
      if (typeof $utils !== "undefined" && $utils.ungzip) {
        var r = $utils.ungzip(new Uint8Array(bytes));
        return toBytes(r);
      }
    } catch (e) {}
    return null;
  }
  function crc32(bytes) {
    var table = crc32.table;
    if (!table) {
      table = crc32.table = [];
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        table[n] = c >>> 0;
      }
    }
    var crc = 0xffffffff;
    for (var i = 0; i < bytes.length; i++)
      crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }
  function gzip(bytes) {
    // gzip with stored (uncompressed) deflate blocks; valid gzip, no $utils needed
    var out = [0x1f,0x8b,8,0,0,0,0,0,0,255];
    var offset = 0;
    do {
      var chunk = Math.min(65535, bytes.length - offset);
      var last = offset + chunk >= bytes.length ? 1 : 0;
      out.push(last, chunk & 0xff, (chunk >> 8) & 0xff,
               (~chunk) & 0xff, ((~chunk) >> 8) & 0xff);
      for (var i = 0; i < chunk; i++) out.push(bytes[offset + i]);
      offset += chunk;
    } while (offset < bytes.length);
    var crc = crc32(bytes), len = bytes.length >>> 0;
    out.push(crc & 0xff, (crc >> 8) & 0xff, (crc >> 16) & 0xff, (crc >> 24) & 0xff,
             len & 0xff, (len >> 8) & 0xff, (len >> 16) & 0xff, (len >> 24) & 0xff);
    return out;
  }

  // ---------- 主逻辑 ----------
  try {
    var url = ($request && $request.url) || "";
    var args = {};
    try {
      var argStr = String(typeof $argument !== "undefined" ? $argument : "");
      if (argStr.indexOf("=") >= 0) {
        argStr.split("&").forEach(function (kv) {
          var i = kv.indexOf("=");
          if (i > 0) args[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1));
        });
      } else if (argStr) {
        var parts = argStr.split(";");
        args.top_keep = parts[0];
        args.bottom_hide = parts[1];
      }
    } catch (e) {}
    var topKeep = (args.top_keep || "推荐").split(/[,|]/).map(function (x) { return x.trim(); }).filter(Boolean);
    var bottomHide = (args.bottom_hide || "关注").split(/[,|]/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (url.indexOf("/api/link/home/framework/tab") >= 0) {
      var raw0 = $response.bodyBytes || $response.body;
      var bytes0 = typeof raw0 === "string" ? utf8Encode(raw0) : Array.prototype.slice.call(raw0);
      if (bytes0[0] === 0x1f && bytes0[1] === 0x8b) {
        var un0 = ungzip(bytes0);
        if (un0) bytes0 = un0;
      }
      var obj0 = JSON.parse(utf8Decode(bytes0));
      var list0 = obj0 && obj0.data && obj0.data.commonResourceList;
      if (list0 && list0.length) {
        obj0.data.commonResourceList = list0.filter(function (i) { return !bottomHide.some(function (k) { return i.title && i.title.indexOf(k) >= 0; }); });
        var out0 = new Uint8Array(gzip(utf8Encode(JSON.stringify(obj0))));
        $done({ body: out0, bodyBytes: out0 });
        return;
      }
      $done({});
      return;
    }
    var raw = toBytes($response.bodyBytes || $response.body);
    if (url.indexOf("rcmd/resource") !== -1) { try { $notification.post("wy-ad", "hit", "len=" + (raw && raw.length)); } catch (e) {} }
    if (raw && isGzip(raw)) { var un0b = ungzip(raw); if (un0b) raw = un0b; }
    if (!raw || raw.length % 16 !== 0) { $done({}); return; }

    var plain = aesDecrypt(raw);
    var wasGzip = isGzip(plain);
    if (wasGzip) {
      var un = ungzip(plain);
      if (!un) { $done({}); return; }
      plain = un;
    }
    var obj = JSON.parse(utf8Decode(plain));
    if (url.indexOf("/link/page/rcmd/resource/show") !== -1) {
      var blocks = obj && obj.data && obj.data.blocks;
      if (!Array.isArray(blocks)) { $done({}); return; }
      var changed = false;
      obj.data.blocks = blocks.filter(function (b) {
        var banners = b && b.nativeData && b.nativeData.banners;
        if (!Array.isArray(banners) || !banners.length) return true;
        var kept = banners.filter(function (bn) {
          return !(bn && (bn.adDispatchJson || bn.typeTitle === "广告" || bn.fromAd || bn.showAdTag));
        });
        if (kept.length !== banners.length) changed = true;
        if (!kept.length) return false;
        b.nativeData.banners = kept;
        return true;
      });
      try { $notification.post("wy-ad", "changed=" + changed, "blocks=" + obj.data.blocks.length); } catch (e) {}
      if (!changed || !obj.data.blocks.length) { $done({}); return; }
      var outB = utf8Encode(JSON.stringify(obj));
      if (wasGzip) outB = gzip(outB);
      var outR = new Uint8Array(aesEncrypt(outB));
      $done({ body: outR, bodyBytes: outR });
      return;
    }
    var list = obj && obj.data && obj.data.commonResourceList;
    if (!Array.isArray(list)) { $done({}); return; }

    if (url.indexOf("/framework/top/tab") !== -1) {
      obj.data.commonResourceList = list.filter(function (it) {
        return it && (topKeep.some(function (k) { return it.title && it.title.indexOf(k) >= 0; }) || (topKeep.indexOf("推荐") >= 0 && it.resCode === "rcmd"));
      });
    } else {
      obj.data.commonResourceList = list.filter(function (it) {
        return it && !bottomHide.some(function (k) { return it.title && it.title.indexOf(k) >= 0; });
      });
    }
    if (obj.data.commonResourceList.length === 0) { $done({}); return; }

    var outBytes = utf8Encode(JSON.stringify(obj));
    if (wasGzip) {
      outBytes = gzip(outBytes);
    }
    var encrypted = aesEncrypt(outBytes);
    var out = new Uint8Array(encrypted);
    $done({ body: out, bodyBytes: out });
  } catch (e) {
    $done({});
  }
})();
