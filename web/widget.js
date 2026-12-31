/**
 * Coffee by Cockpit — embeddable web widget
 * Usage:
 *   <div id="coffee-widget" data-location="Lisbon, PT" data-units="metric" data-hn="3"></div>
 *   <script src="https://cockpitdev.surge.sh/widget.js" defer></script>
 */
(function () {
  'use strict';

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (m) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[m];
    });
  }

  function icon(desc) {
    var d = (desc || '').toLowerCase();
    if (d.indexOf('thunder') > -1) return '⛈';
    if (d.indexOf('snow') > -1 || d.indexOf('sleet') > -1) return '❄';
    if (d.indexOf('rain') > -1 || d.indexOf('drizzle') > -1 || d.indexOf('shower') > -1) return '🌧';
    if (d.indexOf('fog') > -1 || d.indexOf('mist') > -1) return '🌫';
    if (d.indexOf('cloud') > -1 || d.indexOf('overcast') > -1) return '☁';
    if (d.indexOf('sun') > -1 || d.indexOf('clear') > -1) return '☀';
    return '🌤';
  }

  async function fetchJSON(url) {
    var res = await fetch(url, { headers: { 'Accept': 'application/json' } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  async function getWeather(location, units) {
    var loc = location ? encodeURIComponent(location) : '';
    var data = await fetchJSON('https://wttr.in/' + loc + '?format=j1');
    var cur = data.current_condition && data.current_condition[0];
    var area = data.nearest_area && data.nearest_area[0];
    if (!cur) throw new Error('no weather');
    var city = (area && area.areaName && area.areaName[0] && area.areaName[0].value) || location || 'Your area';
    var country = (area && area.country && area.country[0] && area.country[0].value) || '';
    var place = country ? (city + ', ' + country) : city;
    var metric = units !== 'imperial';
    return {
      place: place,
      desc: (cur.weatherDesc && cur.weatherDesc[0] && cur.weatherDesc[0].value) || 'Unknown',
      temp: metric ? cur.temp_C : cur.temp_F,
      unit: metric ? '°C' : '°F',
      feels: metric ? cur.FeelsLikeC : cur.FeelsLikeF,
      humidity: cur.humidity,
      wind: metric ? (cur.windspeedKmph + ' km/h') : (cur.windspeedMiles + ' mph')
    };
  }

  async function getHN(count) {
    var ids = await fetchJSON('https://hacker-news.firebaseio.com/v0/topstories.json');
    var top = (ids || []).slice(0, count);
    var items = await Promise.all(top.map(function (id) {
      return fetchJSON('https://hacker-news.firebaseio.com/v0/item/' + id + '.json').catch(function () { return null; });
    }));
    return items.filter(Boolean).map(function (s) {
      return {
        title: s.title || '(no title)',
        url: s.url || ('https://news.ycombinator.com/item?id=' + s.id),
        score: s.score || 0,
        comments: s.descendants || 0
      };
    });
  }

  function styles() {
    return ''
      + '.cfw{font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#2C241B;background:#FFFDFB;border:1px solid #E6DDD1;border-radius:14px;padding:20px 22px;max-width:680px;box-shadow:0 4px 16px rgba(44,36,27,.05)}'
      + '.cfw *{box-sizing:border-box}'
      + '.cfw-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid #ECE4D9}'
      + '.cfw-brand{font-family:Georgia,"Times New Roman",serif;font-size:20px;font-weight:700;color:#2C241B}'
      + '.cfw-brand span{color:#C86A3A}'
      + '.cfw-tag{font-size:12px;color:#8A8279}'
      + '.cfw-block{margin-bottom:16px}'
      + '.cfw-block:last-child{margin-bottom:0}'
      + '.cfw-label{font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#A94F24;margin-bottom:8px}'
      + '.cfw-label.green{color:#5E8265}'
      + '.cfw-label.purple{color:#7A6A86}'
      + '.cfw-weather{display:flex;align-items:flex-start;gap:12px}'
      + '.cfw-icon{font-size:28px;line-height:1;margin-top:2px}'
      + '.cfw-temp{font-size:22px;font-weight:700;color:#2C241B;line-height:1.2}'
      + '.cfw-desc{font-size:14px;color:#5A524A;margin-top:2px}'
      + '.cfw-meta{font-size:12px;color:#8A8279;margin-top:6px}'
      + '.cfw-stories{list-style:none;padding:0;margin:0}'
      + '.cfw-stories li{padding:8px 0;border-bottom:1px solid #F0EAE2;font-size:14px;line-height:1.5;display:flex;gap:10px;align-items:flex-start}'
      + '.cfw-stories li:last-child{border-bottom:none;padding-bottom:0}'
      + '.cfw-n{color:#A89F94;font-size:12px;min-width:18px;padding-top:2px;font-variant-numeric:tabular-nums}'
      + '.cfw-stories a{color:#2C241B;text-decoration:none}'
      + '.cfw-stories a:hover{color:#C86A3A;text-decoration:underline}'
      + '.cfw-smeta{display:block;font-size:12px;color:#8A8279;margin-top:2px}'
      + '.cfw-foot{margin-top:14px;padding-top:12px;border-top:1px solid #ECE4D9;font-size:12px;color:#8A8279;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}'
      + '.cfw-foot a{color:#A94F24;text-decoration:none}'
      + '.cfw-foot a:hover{text-decoration:underline}'
      + '.cfw-err{font-size:13px;color:#8A8279;font-style:italic}'
      + '.cfw-loading{font-size:14px;color:#8A8279;padding:10px 0}'
      + '.cfw-note{font-size:12px;color:#8A8279;background:#FAF7F2;border:1px solid #EFE8DE;border-radius:8px;padding:10px 12px;line-height:1.6}'
      + '@media (prefers-color-scheme: dark){'
      + '.cfw{background:#25221F;color:#E8E2DA;border-color:#3A3530;box-shadow:none}'
      + '.cfw-head,.cfw-foot,.cfw-stories li{border-color:#3A3530}'
      + '.cfw-brand,.cfw-temp,.cfw-stories a{color:#F0EBE4}'
      + '.cfw-tag,.cfw-meta,.cfw-smeta,.cfw-foot,.cfw-n,.cfw-err,.cfw-loading,.cfw-desc,.cfw-note{color:#A8A29A}'
      + '.cfw-note{background:#2A2724;border-color:#3A3530}'
      + '.cfw-stories a:hover{color:#F2A66A}'
      + '.cfw-foot a{color:#F2A66A}'
      + '}';
  }

  function render(root, state) {
    var w = state.weather;
    var hn = state.hn;
    var hnCount = state.hnCount;

    var weatherHtml = '';
    if (w && w.error) {
      weatherHtml = '<div class="cfw-err">Weather unavailable right now.</div>';
    } else if (w) {
      weatherHtml = ''
        + '<div class="cfw-weather">'
        +   '<div class="cfw-icon">' + icon(w.desc) + '</div>'
        +   '<div>'
        +     '<div class="cfw-temp">' + esc(w.temp) + esc(w.unit) + ' <span style="font-weight:500;font-size:16px;color:#6A6259">' + esc(w.desc) + '</span></div>'
        +     '<div class="cfw-desc">' + esc(w.place) + '</div>'
        +     '<div class="cfw-meta">Feels like ' + esc(w.feels) + esc(w.unit) + ' · Humidity ' + esc(w.humidity) + '% · Wind ' + esc(w.wind) + '</div>'
        +   '</div>'
        + '</div>';
    }

    var hnHtml = '';
    if (hn && hn.error) {
      hnHtml = '<div class="cfw-err">Hacker News unavailable right now.</div>';
    } else if (hn && hn.length) {
      hnHtml = '<ul class="cfw-stories">' + hn.map(function (s, i) {
        return '<li>'
          + '<span class="cfw-n">' + (i + 1) + '.</span>'
          + '<div><a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title) + '</a>'
          + '<span class="cfw-smeta">▲ ' + esc(s.score) + ' · ' + esc(s.comments) + ' comments</span></div>'
          + '</li>';
      }).join('') + '</ul>';
    }

    root.innerHTML = ''
      + '<div class="cfw-head">'
      +   '<div class="cfw-brand"><img src="https://cockpitdev.surge.sh/logo.svg" alt="" width="22" height="22" style="border-radius:6px;vertical-align:-4px;margin-right:7px">cof<span>fee</span></div>'
      +   '<div class="cfw-tag">by cockpit · your terminal start page</div>'
      + '</div>'
      + '<div class="cfw-block">'
      +   '<div class="cfw-label">Weather</div>'
      +   weatherHtml
      + '</div>'
      + '<div class="cfw-block">'
      +   '<div class="cfw-label purple">Hacker News</div>'
      +   hnHtml
      + '</div>'
      + '<div class="cfw-note" style="margin-top:14px;">☕ Want your <strong>git commit streak</strong> too? That one lives in the <a href="https://cockpitdev.surge.sh/install" style="color:#A94F24;">Coffee CLI</a> &mdash; your commit history stays on your machine.</div>'
      + '<div class="cfw-foot">'
      +   '<span>Live snapshot</span>'
      +   '<a href="https://cockpitdev.surge.sh/coffee" target="_blank" rel="noopener">Get Coffee free →</a>'
      + '</div>';
  }

  async function init() {
    var root = document.getElementById('coffee-widget');
    if (!root) return;

    // inject styles once
    if (!document.getElementById('coffee-widget-styles')) {
      var style = document.createElement('style');
      style.id = 'coffee-widget-styles';
      style.textContent = styles();
      document.head.appendChild(style);
    }

    var location = root.getAttribute('data-location') || '';
    var units = root.getAttribute('data-units') || 'metric';
    var hnCount = parseInt(root.getAttribute('data-hn') || '5', 10);
    if (!(hnCount > 0)) hnCount = 5;

    root.innerHTML = '<div class="cfw"><div class="cfw-loading">☕ Brewing your Coffee...</div></div>';

    var results = await Promise.all([
      getWeather(location, units).catch(function (e) { return { error: e.message }; }),
      getHN(hnCount).catch(function (e) { return { error: e.message }; })
    ]);

    // Re-wrap with container class
    root.innerHTML = '<div class="cfw"></div>';
    var inner = root.querySelector('.cfw');
    render(inner, { weather: results[0], hn: results[1], hnCount: hnCount });
  }

  window.CoffeeWidget = { refresh: init };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
