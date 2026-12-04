/* ===================================================================
   services.js —— 配置存储 / 事件总线 / 高德 Web 服务(REST) 封装
   纯前端，无构建，无后端。所有 Key 只存 localStorage。
   =================================================================== */
(function (global) {
  'use strict';

  var Trip = global.Trip = global.Trip || {};

  /* ---------------------------- 配置 ---------------------------- */
  var STORE_KEY = 'trip-assistant.config.v1';

  var DEFAULTS = {
    deepseekKey: '',
    deepseekModel: 'deepseek-chat',
    deepseekBase: 'https://api.deepseek.com',
    amapRestKey: '',
    amapJsKey: '',
    amapSecurityCode: '',
    city: '深圳',
    viewMode: '2D',
    theme: 'light'
  };

  var Config = {
    get: function () {
      var saved = {};
      try { saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {}; } catch (e) { saved = {}; }
      var out = {};
      for (var k in DEFAULTS) if (Object.prototype.hasOwnProperty.call(DEFAULTS, k)) out[k] = DEFAULTS[k];
      for (var j in saved) if (Object.prototype.hasOwnProperty.call(saved, j)) out[j] = saved[j] == null ? '' : saved[j];
      return out;
    },
    save: function (patch) {
      var next = this.get();
      for (var k in patch) if (Object.prototype.hasOwnProperty.call(patch, k)) next[k] = patch[k];
      try { localStorage.setItem(STORE_KEY, JSON.stringify(next)); } catch (e) { /* 隐私模式忽略 */ }
      return next;
    },
    clear: function () {
      try { localStorage.removeItem(STORE_KEY); } catch (e) {}
      return this.get();
    },
    hasDeepSeek: function () { return !!String(this.get().deepseekKey || '').trim(); },
    hasRest: function () { return !!String(this.get().amapRestKey || '').trim(); },
    hasJsApi: function () { return !!String(this.get().amapJsKey || '').trim(); }
  };

  /* ---------------------------- 事件总线 ---------------------------- */
  var Bus = {
    _map: {},
    on: function (evt, fn) {
      (this._map[evt] || (this._map[evt] = [])).push(fn);
      return this;
    },
    emit: function (evt, payload) {
      var list = this._map[evt] || [];
      for (var i = 0; i < list.length; i++) {
        try { list[i](payload); } catch (e) { console.error('[bus]', evt, e); }
      }
    }
  };

  /* ---------------------------- 通用工具 ---------------------------- */
  // 高德接口经常把空值返回成 []，这里统一成字符串
  function one(v) {
    if (Array.isArray(v)) return v.length ? (v[0] == null ? '' : String(v[0])) : '';
    return v == null ? '' : String(v);
  }

  function num(v) {
    var n = Number(v);
    return isFinite(n) ? n : 0;
  }

  function isLngLat(v) {
    return /^-?\d+(\.\d+)?\s*,\s*-?\d+(\.\d+)?$/.test(String(v || '').trim());
  }

  function fetchJSON(url, opts, timeoutMs) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, timeoutMs || 20000);
    var init = Object.assign({ method: 'GET' }, opts || {});
    if (ctrl) init.signal = ctrl.signal;
    return fetch(url, init).then(function (res) {
      clearTimeout(timer);
      if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + res.statusText);
      return res.text().then(function (txt) {
        try { return JSON.parse(txt); }
        catch (e) { throw new Error('返回内容不是 JSON，可能被拦截或 Key 无效'); }
      });
    }, function (err) {
      clearTimeout(timer);
      if (err && err.name === 'AbortError') throw new Error('请求超时');
      throw new Error(err && err.message ? err.message : '网络异常');
    });
  }

  // 高德 Web 服务支持 callback 参数；用 JSONP 规避 file:// 页面的跨域限制。
  function jsonp(url, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var name = '__tripJsonp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2);
      var script = document.createElement('script');
      var settled = false;
      var timer = null;

      function cleanup() {
        if (timer) clearTimeout(timer);
        try { delete global[name]; } catch (e) { global[name] = undefined; }
        if (script.parentNode) script.parentNode.removeChild(script);
      }
      function finish(err, data) {
        if (settled) return;
        settled = true;
        cleanup();
        if (err) reject(err); else resolve(data);
      }

      global[name] = function (data) { finish(null, data); };
      script.charset = 'utf-8';
      script.async = true;
      script.onerror = function () { finish(new Error('高德接口请求失败：网络异常或回调被拦截')); };
      timer = setTimeout(function () { finish(new Error('高德接口请求超时')); }, timeoutMs || 20000);

      script.src = url + (url.indexOf('?') >= 0 ? '&' : '?') +
        'output=JSON&callback=' + encodeURIComponent(name) + '&_=' + Date.now();
      document.head.appendChild(script);
    });
  }

  /* ---------------------------- 高德 REST ---------------------------- */
  var V3 = 'https://restapi.amap.com/v3';
  var V4 = 'https://restapi.amap.com/v4';

  function buildUrl(base, path, params, key) {
    var parts = [];
    for (var k in params) {
      if (!Object.prototype.hasOwnProperty.call(params, k)) continue;
      var v = params[k];
      if (v === undefined || v === null || v === '') continue;
      parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(v));
    }
    parts.push('key=' + encodeURIComponent(key));
    return base + path + '?' + parts.join('&');
  }

  function checkPayload(data) {
    if (!data || typeof data !== 'object') throw new Error('接口未返回数据');
    if (data.status !== undefined) {
      if (String(data.status) !== '1') {
        throw new Error('高德接口报错：' + (data.info || '未知错误') + '（infocode ' + (data.infocode || '-') + '）');
      }
      return data;
    }
    if (data.errcode !== undefined) {
      if (Number(data.errcode) !== 0) {
        throw new Error('高德接口报错：' + (data.errmsg || data.errdetail || '未知错误') + '（errcode ' + data.errcode + '）');
      }
      return data;
    }
    return data;
  }

  function request(base, path, params, key) {
    var k = key || Config.get().amapRestKey;
    if (!String(k || '').trim()) {
      throw new Error('未配置高德 Web 服务 Key，无法调用该接口');
    }
    var url = buildUrl(base, path, params || {}, k);
    return jsonp(url).then(checkPayload);
  }

  function normPoi(p) {
    return {
      name: one(p.name),
      address: one(p.address),
      location: one(p.location),
      type: one(p.type),
      tel: one(p.tel),
      distance: one(p.distance),
      adcode: one(p.adcode),
      cityname: one(p.cityname),
      pname: one(p.pname)
    };
  }

  function joinPath(polylines) {
    var pts = [];
    (polylines || []).forEach(function (str) {
      if (!str) return;
      String(str).split(';').forEach(function (pair) {
        var arr = pair.split(',');
        if (arr.length < 2) return;
        var lng = Number(arr[0]);
        var lat = Number(arr[1]);
        if (isFinite(lng) && isFinite(lat)) pts.push([lng, lat]);
      });
    });
    return pts;
  }

  var Rest = {
    one: one,
    num: num,
    isLngLat: isLngLat,

    /* IP 定位 */
    ipLocation: function (key) {
      return request(V3, '/ip', {}, key).then(function (d) {
        var out = {
          province: one(d.province),
          city: one(d.city),
          adcode: one(d.adcode),
          rectangle: one(d.rectangle),
          country: one(d.country) || '中国'
        };
        if (!out.province && !out.city) throw new Error('IP 定位未返回有效城市（可能是境外 IP 或 Key 权限不足）');
        out.note = '该结果基于当前出口 IP，可能与真实位置不一致';
        return out;
      });
    },

    /* 地理编码：地址 -> 坐标 */
    geocode: function (address, city, key) {
      if (!String(address || '').trim()) throw new Error('地址不能为空');
      return request(V3, '/geocode/geo', { address: address, city: city || '' }, key).then(function (d) {
        var list = (d.geocodes || []).filter(function (g) { return one(g.location); });
        if (!list.length) throw new Error('未找到该地址的坐标：' + address);
        return list.slice(0, 3).map(function (g) {
          return {
            formatted: one(g.formatted_address),
            location: one(g.location),
            adcode: one(g.adcode),
            level: one(g.level),
            city: one(g.city),
            district: one(g.district)
          };
        });
      });
    },

    /* 逆地理编码：坐标 -> 地址 */
    regeocode: function (lnglat, key) {
      if (!isLngLat(lnglat)) throw new Error('坐标格式应为 "经度,纬度"，例如 114.057,22.543');
      return request(V3, '/geocode/regeo', { location: String(lnglat).replace(/\s+/g, ''), radius: 500, extensions: 'base' }, key).then(function (d) {
        var rc = d.regeocode || {};
        var ac = rc.addressComponent || {};
        var sn = ac.streetNumber || {};
        return {
          formatted: one(rc.formatted_address),
          province: one(ac.province),
          city: one(ac.city) || one(ac.province),
          district: one(ac.district),
          township: one(ac.township),
          street: one(sn.street),
          streetNumber: one(sn.number),
          adcode: one(ac.adcode)
        };
      });
    },

    /* 关键字搜索 */
    searchText: function (opt, key) {
      opt = opt || {};
      if (!String(opt.keywords || '').trim()) throw new Error('关键字不能为空');
      return request(V3, '/place/text', {
        keywords: opt.keywords,
        city: opt.city || '',
        citylimit: opt.citylimit ? 'true' : '',
        types: opt.types || '',
        offset: Math.min(25, opt.size || 10),
        page: opt.page || 1,
        extensions: 'base'
      }, key).then(function (d) {
        return (d.pois || []).map(normPoi).filter(function (p) { return p.name && p.location; });
      });
    },

    /* 周边搜索 */
    searchAround: function (opt, key) {
      opt = opt || {};
      if (!isLngLat(opt.location)) throw new Error('周边搜索需要中心点坐标 "经度,纬度"');
      return request(V3, '/place/around', {
        location: String(opt.location).replace(/\s+/g, ''),
        keywords: opt.keywords || '',
        types: opt.types || '',
        radius: Math.min(50000, Math.max(50, opt.radius || 2000)),
        sortrule: opt.sortrule || 'distance',
        offset: Math.min(25, opt.size || 10),
        page: opt.page || 1,
        extensions: 'base'
      }, key).then(function (d) {
        return (d.pois || []).map(normPoi).filter(function (p) { return p.name && p.location; });
      });
    },

    /* 路径规划 */
    planRoute: function (opt, key) {
      opt = opt || {};
      var mode = String(opt.mode || 'driving').toLowerCase();
      var origin = String(opt.origin || '').replace(/\s+/g, '');
      var destination = String(opt.destination || '').replace(/\s+/g, '');
      if (!isLngLat(origin) || !isLngLat(destination)) throw new Error('起点和终点必须是 "经度,纬度" 坐标');

      if (mode === 'bicycling') {
        return request(V4, '/direction/bicycling', { origin: origin, destination: destination }, key).then(function (d) {
          var p = (d.data && d.data.paths && d.data.paths[0]) || null;
          if (!p) throw new Error('未找到骑行方案');
          var steps = (p.steps || []).slice(0, 12);
          return {
            mode: 'bicycling',
            distance: num(p.distance),
            duration: num(p.duration),
            steps: steps.map(function (s) {
              return { instruction: one(s.instruction), road: one(s.road), distance: num(s.distance) };
            }),
            path: joinPath(steps.map(function (s) { return s.polyline; }))
          };
        });
      }

      if (mode === 'transit') {
        var city = opt.city || Config.get().city;
        if (!city) throw new Error('公交规划需要 city 参数');
        return request(V3, '/direction/transit/integrated', {
          origin: origin, destination: destination,
          city: city, cityd: opt.cityd || city, extensions: 'all'
        }, key).then(function (d) {
          var t = (d.route && d.route.transits && d.route.transits[0]) || null;
          if (!t) throw new Error('未找到公交/地铁方案');
          var steps = [];
          var polys = [];
          (t.segments || []).forEach(function (seg) {
            if (seg.walking && seg.walking.steps) {
              var wd = 0;
              seg.walking.steps.forEach(function (s) { wd += num(s.distance); if (s.polyline) polys.push(s.polyline); });
              if (wd > 0) steps.push('步行约 ' + Math.round(wd) + ' 米');
            }
            if (seg.bus && seg.bus.buslines && seg.bus.buslines[0]) {
              var bl = seg.bus.buslines[0];
              if (bl.polyline) polys.push(bl.polyline);
              steps.push(
                one(bl.name) + '：' + one(bl.departure_stop && bl.departure_stop.name) +
                ' → ' + one(bl.arrival_stop && bl.arrival_stop.name) +
                '（' + num(bl.via_num) + ' 站）'
              );
            }
            if (seg.railway && seg.railway.name) steps.push('铁路：' + one(seg.railway.name));
            if (seg.taxi && num(seg.taxi.distance) > 0) steps.push('打车约 ' + Math.round(num(seg.taxi.distance)) + ' 米');
          });
          return {
            mode: 'transit',
            distance: num(t.distance),
            duration: num(t.duration),
            cost: num(t.cost),
            taxi_cost: num(t.taxi_cost),
            steps: steps,
            path: joinPath(polys)
          };
        });
      }

      var path = mode === 'walking' ? '/direction/walking' : '/direction/driving';
      return request(V3, path, {
        origin: origin,
        destination: destination,
        extensions: 'all',
        strategy: opt.strategy === undefined ? 0 : opt.strategy
      }, key).then(function (d) {
        var p = (d.route && d.route.paths && d.route.paths[0]) || null;
        if (!p) throw new Error('未找到路线方案');
        var steps = (p.steps || []).slice(0, 12);
        var out = {
          mode: mode === 'walking' ? 'walking' : 'driving',
          distance: num(p.distance),
          duration: num(p.duration),
          steps: steps.map(function (s) {
            return { instruction: one(s.instruction), road: one(s.road), distance: num(s.distance), duration: num(s.duration) };
          }),
          path: joinPath(steps.map(function (s) { return s.polyline; }))
        };
        if (p.taxi_cost) out.taxi_cost = num(String(p.taxi_cost).split('.')[0]);
        if (p.tolls) out.tolls = num(p.tolls);
        if (p.traffic_lights) out.traffic_lights = num(p.traffic_lights);
        return out;
      });
    },

    /* 天气（city 支持 adcode；传城市名时会先地理编码） */
    weather: function (opt, key) {
      opt = opt || {};
      var city = String(opt.city || Config.get().city || '').trim();
      var wantForecast = opt.type === 'forecast';
      if (!city) throw new Error('缺少城市参数');

      var toAdcode;
      if (/^\d{6}$/.test(city)) {
        toAdcode = Promise.resolve(city);
      } else {
        toAdcode = Rest.geocode(city, '', key).then(function (list) {
          if (!list[0] || !list[0].adcode) throw new Error('无法解析城市编码：' + city);
          return list[0].adcode;
        });
      }

      return toAdcode.then(function (adcode) {
        return request(V3, '/weather/weatherInfo', {
          city: adcode,
          extensions: wantForecast ? 'all' : 'base'
        }, key);
      }).then(function (d) {
        var live = (d.lives && d.lives[0]) || null;
        var fc = (d.forecasts && d.forecasts[0]) || null;

        if (wantForecast && fc) {
          return {
            type: 'forecast',
            city: one(fc.city),
            adcode: one(fc.adcode),
            reporttime: one(fc.reporttime),
            casts: (fc.casts || []).slice(0, 4).map(function (c) {
              return {
                date: one(c.date),
                week: one(c.week),
                dayweather: one(c.dayweather),
                nightweather: one(c.nightweather),
                daytemp: one(c.daytemp),
                nighttemp: one(c.nighttemp),
                daywind: one(c.daywind),
                daypower: one(c.daypower)
              };
            })
          };
        }

        if (live) {
          return {
            type: 'live',
            city: one(live.city),
            adcode: one(live.adcode),
            weather: one(live.weather),
            temperature: one(live.temperature),
            winddirection: one(live.winddirection),
            windpower: one(live.windpower),
            humidity: one(live.humidity),
            reporttime: one(live.reporttime)
          };
        }

        throw new Error('天气接口未返回有效数据（该城市可能暂不支持）');
      });
    },

    /* 行政区查询：拿城市中心与 adcode */
    district: function (keywords, key) {
      if (!String(keywords || '').trim()) throw new Error('缺少行政区关键字');
      return request(V3, '/config/district', {
        keywords: keywords,
        subdistrict: 0,
        extensions: 'base'
      }, key).then(function (d) {
        var list = d.districts || [];
        if (!list.length) throw new Error('未找到该行政区：' + keywords);
        var it = list[0];
        return {
          name: one(it.name),
          adcode: one(it.adcode),
          citycode: one(it.citycode),
          center: one(it.center),
          level: one(it.level)
        };
      });
    },

    /* 静态地图 URL */
    staticMapUrl: function (opt) {
      opt = opt || {};
      var key = Config.get().amapRestKey;
      if (!String(key || '').trim()) throw new Error('未配置高德 Web 服务 Key，无法生成静态地图');
      if (!isLngLat(opt.center)) throw new Error('静态地图需要中心点坐标 "经度,纬度"');
      var zoom = Math.max(4, Math.min(17, num(opt.zoom) || 12));
      var size = opt.size || '750*500';
      var url = 'https://restapi.amap.com/v3/staticmap?location=' + encodeURIComponent(String(opt.center).replace(/\s+/g, '')) +
        '&zoom=' + zoom + '&size=' + size + '&scale=2&key=' + encodeURIComponent(key);
      var markers = (opt.markers || []).slice(0, 5);
      markers.forEach(function (m, i) {
        var loc = String(m).replace(/\s+/g, '');
        if (!isLngLat(loc)) return;
        url += '&markers=mid,0x12b7a2,' + (i + 1) + ':' + loc;
      });
      return url;
    },

    /* 连通性测试（用于配置弹窗） */
    test: function (key) {
      return request(V3, '/ip', {}, key).then(function (d) {
        return one(d.city) || one(d.province) || '可用';
      });
    }
  };

  Trip.Config = Config;
  Trip.Bus = Bus;
  Trip.Rest = Rest;
  Trip.util = { one: one, num: num, fetchJSON: fetchJSON, isLngLat: isLngLat };
})(window);
