// YouTube 顶部标签过滤:只保留指定标签(默认 首页,订阅)
// 数据为 protobuf: Browse.field9 -> 58173949(singleColumn) -> field1(tabs,重复) -> 58174010(tabRenderer) -> field2(标题)
(function () {
  function readVarint(b, i) {
    var r = 0, s = 0;
    while (i < b.length) {
      var x = b[i++];
      r += (x & 127) * Math.pow(2, s);
      if (!(x & 128)) return [r, i];
      s += 7;
      if (s > 56) throw new Error("varint");
    }
    throw new Error("varint eof");
  }
  function parse(b) {
    var out = [], i = 0;
    while (i < b.length) {
      var start = i, t = readVarint(b, i); i = t[1];
      var no = Math.floor(t[0] / 8), wire = t[0] & 7, data = null;
      if (!no) throw new Error("field0");
      if (wire === 0) { var v = readVarint(b, i); i = v[1]; }
      else if (wire === 2) {
        var l = readVarint(b, i); i = l[1];
        if (i + l[0] > b.length) throw new Error("len");
        data = b.subarray(i, i + l[0]); i += l[0];
      }
      else if (wire === 1) i += 8;
      else if (wire === 5) i += 4;
      else throw new Error("wire " + wire);
      if (i > b.length) throw new Error("overflow");
      out.push({ no: no, wire: wire, raw: b.subarray(start, i), data: data });
    }
    return out;
  }
  function encVarint(n) {
    var out = [];
    do { var x = n % 128; n = Math.floor(n / 128); out.push(n ? x | 128 : x); } while (n);
    return out;
  }
  function wrap(no, data) {
    var head = encVarint(no * 8 + 2).concat(encVarint(data.length));
    var out = new Uint8Array(head.length + data.length);
    out.set(head, 0); out.set(data, head.length);
    return out;
  }
  function concat(parts) {
    var len = 0; parts.forEach(function (p) { len += p.length; });
    var out = new Uint8Array(len), o = 0;
    parts.forEach(function (p) { out.set(p, o); o += p.length; });
    return out;
  }
  function titleOf(tabData) {
    try {
      var tr = parse(tabData).filter(function (f) { return f.no === 58174010 && f.wire === 2; })[0];
      if (!tr) return null;
      var t = parse(tr.data).filter(function (f) { return f.no === 2 && f.wire === 2; })[0];
      if (!t) return null;
      return new TextDecoder("utf-8").decode(t.data);
    } catch (e) { return null; }
  }
  try {
    var keep = String(typeof $argument !== "undefined" && $argument ? $argument : "首页,订阅")
      .split(/[,|]/).map(function (x) { return x.trim(); }).filter(Boolean);
    var raw = $response.bodyBytes || $response.body;
    var bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
    var top = parse(bytes);
    var changed = false;
    var outTop = top.map(function (f) {
      if (f.no !== 9 || f.wire !== 2) return f.raw;
      var content = parse(f.data);
      var outContent = content.map(function (c) {
        if (c.no !== 58173949 || c.wire !== 2) return c.raw;
        var sc = parse(c.data);
        var tabs = sc.filter(function (x) { return x.no === 1 && x.wire === 2; });
        if (tabs.length < 2) return c.raw;
        var kept = sc.filter(function (x) {
          if (x.no !== 1 || x.wire !== 2) return true;
          var title = titleOf(x.data);
          if (!title) return true;
          var ok = keep.some(function (k) { return title.indexOf(k) >= 0; });
          if (!ok) changed = true;
          return ok;
        });
        if (!changed) return c.raw;
        return wrap(58173949, concat(kept.map(function (x) { return x.raw; })));
      });
      return changed ? wrap(9, concat(outContent)) : f.raw;
    });
    if (!changed) { $done({}); return; }
    try { $notification.post("yt-chips", "顶部标签已过滤", "只留 " + keep.join(",")); } catch (e) {}
    var out = concat(outTop);
    $done({ body: out, bodyBytes: out });
  } catch (e) {
    $done({});
  }
})();
