(function () {
  'use strict';
  var TA = window.TA;

  TA.amap.weather = async function (cityValue) {
    var city = String(cityValue || '').trim();
    if (!city) throw new Error('天气查询需要城市名或 adcode');

    var adcode = '';
    if (/^\d{6}$/.test(city)) adcode = city;
    else if (/^\d{4}$/.test(city)) adcode = city + '00';
    else {
      var geo = await TA.amap.geocode(city);
      adcode = geo.adcode;
    }
    if (!adcode) throw new Error('无法解析城市 adcode');

    var all = await TA.amapRequest('/v3/weather/weatherInfo', { city: adcode, extensions: 'all' });
    var base = null;
    try {
      base = await TA.amapRequest('/v3/weather/weatherInfo', { city: adcode, extensions: 'base' });
    } catch (e) { /* 实时天气失败时保留预报 */ }

    var forecasts = all.forecasts || [];
    var forecast = forecasts[0] || {};
    var lives = (base && base.lives) || all.lives || [];
    var live = lives[0] || null;
    var casts = (forecast.casts || []).slice(0, 5).map(function (item) {
      return {
        date: item.date || '',
        dayweather: item.dayweather || '',
        nightweather: item.nightweather || '',
        daytemp: item.daytemp || '',
        nighttemp: item.nighttemp || '',
        daywind: item.daywind || '',
        daypower: item.daypower || ''
      };
    });

    if (!live && !casts.length) throw new Error('高德未返回该城市的天气数据');
    return {
      city: forecast.city || (live && live.city) || city,
      adcode: adcode,
      live: live ? {
        weather: live.weather || '',
        temperature: live.temperature || '',
        winddirection: live.winddirection || '',
        windpower: live.windpower || '',
        humidity: live.humidity || '',
        reporttime: live.reporttime || ''
      } : null,
      casts: casts,
      reporttime: (live && live.reporttime) || forecast.reporttime || ''
    };
  };

  TA.amap.staticMapUrl = function (options) {
    var key = (TA.state.settings || {}).amapWebKey;
    if (!key) throw new Error('未配置高德 Web 服务 Key，无法生成静态地图');
    var opts = options || {};
    var markers = (opts.markers || []).map(function (marker, index) {
      var location = TA.locationString(marker.location);
      if (!location) return null;
      return {
        location: location,
        name: marker.name || '',
        label: String(marker.label || String.fromCharCode(65 + (index % 26))).slice(0, 1).toUpperCase()
      };
    }).filter(Boolean);

    var center = TA.locationString(opts.center);
    if (!center && markers.length) center = markers[0].location;
    if (!center) throw new Error('静态地图需要中心点或至少一个标记');

    var size = opts.size || '750*500';
    if (!/^\d{3,4}\*\d{3,4}$/.test(size)) size = '750*500';
    var params = new URLSearchParams();
    params.set('key', key);
    params.set('location', center);
    params.set('zoom', TA.clamp(opts.zoom || 12, 3, 18));
    params.set('size', size);
    params.set('scale', '2');
    params.set('traffic', '0');
    if (markers.length) {
      params.set('markers', markers.slice(0, 8).map(function (marker) {
        return 'size:mid|color:0x2563eb|label:' + marker.label + '|' + marker.location;
      }).join(';'));
    }
    return 'https://restapi.amap.com/v3/staticmap?' + params.toString();
  };
})();
