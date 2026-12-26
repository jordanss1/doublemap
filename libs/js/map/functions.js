/// <reference path="../jquery.js" />
const historyFog = {
  range: [0.8, 8],
  color: '#e0d8c0',
  'horizon-blend': 0.3,
  'high-color': '#a0a0c0',
  'space-color': '#1a1a2a',
  'star-intensity': 0.1,
};

const selectedEventFog = {
  range: [0.5, 10],
  color: '#e0f0ff',
  'horizon-blend': 0.2,
  'high-color': '#4682b4',
  'space-color': '#191970',
  'star-intensity': 0.4,
};

// Namespace custom sprite icons so they cannot collide with a style's own
// iconset; duplicate names make Mapbox abort its sprite load and skip marking
// workers as sprite-ready, which prevents all vector tiles from rendering.
const POI_ICON_PREFIX = 'doublemap-poi-';

function getPoiIconId(iconName) {
  return `${POI_ICON_PREFIX}${iconName}`;
}

function normalizeHistoricalEvents(events) {
  if (Array.isArray(events)) return events;

  if (events && typeof events === 'object') {
    return Object.values(events);
  }

  return [];
}

function nightNavStyles(map) {
  map.setFog({
    color: 'rgb(11, 11, 25)',
    'high-color': 'rgb(36, 92, 223)',
    'horizon-blend': 0.02,
    'space-color': 'rgb(11, 11, 25)',
    'star-intensity': 0.6,
  });

  map.setPaintProperty('water', 'fill-color', [
    'interpolate',
    ['linear'],
    ['zoom'],
    0,
    'rgb(10, 20, 40)',
    8,
    'rgb(20, 40, 80)',
  ]);

  map.setPaintProperty('water', 'fill-antialias', true);
  map.setPaintProperty('water', 'fill-opacity', 0.9);

  map.addLayer(
    {
      id: 'water-sheen',
      type: 'fill',
      source: 'composite',
      'source-layer': 'water',
      layout: {},
      paint: {
        'fill-color': 'rgb(100, 100, 255)',
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 0, 0.02, 8, 0.1],
      },
    },
    'water'
  );
}

async function applyCountryLayers() {
  if (!map.getSource('country-borders')) {
    map.addSource('country-borders', {
      type: 'vector',
      tiles: [
        window.location.origin + '/tileserver/data/countries/{z}/{x}/{y}.pbf',
      ],
      promoteId: 'iso_a2',
    });
  }

  const lineColor =
    historyMode || currentBaseLayer === 'Standard'
      ? ['rgba(70, 130, 180, .8)', 'rgba(70, 130, 180, .3)']
      : ['rgba(248, 113, 113, 0.8)', 'rgba(248, 113, 113,.3)'];

  const fillColor =
    historyMode || currentBaseLayer === 'Dark'
      ? 'rgba(79, 70, 229, .6)'
      : 'rgba(94, 234, 212, .6)';

  if (!map.getLayer('chosen-country-fill')) {
    map.addLayer({
      id: 'chosen-country-fill',
      type: 'fill',
      source: 'country-borders',
      'source-layer': 'country_bordersgeo',
      maxzoom: 9,
      paint: {
        'fill-color': fillColor,
        'fill-opacity': [
          'case',
          ['boolean', ['feature-state', 'chosen'], false],
          1,
          0,
        ],
        'fill-emissive-strength': 10,
      },
    });
  }

  if (!map.getLayer('chosen-country-line')) {
    map.addLayer({
      id: 'chosen-country-line',
      type: 'line',
      source: 'country-borders',
      'source-layer': 'country_bordersgeo',
      maxzoom: 9,
      paint: {
        'line-color': [
          'case',
          ['boolean', ['feature-state', 'chosen'], false],
          ...lineColor,
        ],
        'line-width': [
          'case',
          ['boolean', ['feature-state', 'chosen'], false],
          4,
          0,
        ],
        'line-blur': [
          'case',
          ['boolean', ['feature-state', 'chosen'], false],
          1,
          0,
        ],
        'line-emissive-strength': 10,
      },
    });

    if (!map.getLayer('hovered-country-fill')) {
      map.addLayer({
        id: 'hovered-country-fill',
        type: 'fill',
        source: 'country-borders',
        'source-layer': 'country_bordersgeo',
        maxzoom: 6,
        paint: {
          'fill-color': fillColor,
          'fill-opacity': [
            'case',
            ['boolean', ['feature-state', 'hover'], false],
            1,
            0,
          ],
          'fill-emissive-strength': 10,
        },
      });
    }

    if (!map.getLayer('hovered-country-line')) {
      map.addLayer({
        id: 'hovered-country-line',
        type: 'line',
        source: 'country-borders',
        'source-layer': 'country_bordersgeo',
        maxzoom: 6,
        paint: {
          'line-color': [
            'case',
            ['boolean', ['feature-state', 'hover'], false],
            ...lineColor,
          ],
          'line-width': [
            'case',
            ['boolean', ['feature-state', 'hover'], false],
            8,
            2,
          ],
          'line-blur': [
            'case',
            ['boolean', ['feature-state', 'hover'], false],
            6,
            1,
          ],
        },
      });
    }
  }
}

async function updateChosenCountryState(iso_a2) {
  if (chosenCountryISO) {
    setFeatureStateSafe(
      {
        source: 'country-borders',
        sourceLayer: 'country_bordersgeo',
        id: chosenCountryISO,
      },
      { chosen: false }
    );
  }

  if (!iso_a2) {
    setLayerVisibility('hovered-country-fill', 'visible');
    setLayerVisibility('hovered-country-line', 'visible');

    changeExitButton(true);

    if (window.innerWidth <= 424) {
      $('#left-panel').attr('aria-hidden', 'false');
    }

    if (countryPopup) {
      countryPopup.remove();
      countryPopup = null;
    }

    chosenCountryISO = null;
    return;
  } else {
    setLayerVisibility('hovered-country-fill', 'none');
    setLayerVisibility('hovered-country-line', 'none');

    if (map.getSource('markers-source')) {
      map.getSource('markers-source').setData({
        type: 'FeatureCollection',
        features: [],
      });
    }

    if (historyMode) {
      await returnToDefaultHistoryMap();
    }

    $('#left-panel').attr('aria-expanded', 'false');

    if (window.innerWidth <= 424) {
      $('#left-panel').attr('aria-hidden', 'true');
    }

    historicalEvents = [];
    currentPoiCategory = 'default';
    currentMarker = null;

    addPoiSourceAndLayer([], 'default-pois');

    changeExitButton(false, 'Exit country information');

    setFeatureStateSafe(
      {
        source: 'country-borders',
        sourceLayer: 'country_bordersgeo',
        id: iso_a2,
      },
      { chosen: true }
    );

    chosenCountryISO = iso_a2;
  }
}

let timeout;
let currentMapPaddingLeft = 80;

function applyHistoryHtml(enabled) {
  const topPanel = document.getElementById('top-panel');
  if (topPanel) {
    topPanel.dataset.layout = enabled ? 'history' : 'normal';
    updateTopPanelPadding();
  }

  const disabledDuringHistoryMode = enabled ? 'true' : 'false';
  const enabledDuringHistoryMode = enabled ? 'false' : 'true';

  const isDaySliderEnabled =
    $('#day-slider-container-lg').attr('aria-disabled') === 'false' ||
    $('#day-slider-container-sm').attr('aria-disabled') === 'false';

  if (enabled) {
    $('#top-panel')
      .removeClass('grid-cols-3')
      .addClass('grid-cols-[150px_1fr_auto]');

    $('#history-container, #country-select-button').addClass(
      'animate-start_absolute'
    );
    $('#search-container').children().removeClass('animate-start_absolute');
    $('#select-container').removeClass('animate-start_absolute');
    $('#select-container').addClass('animate-end_absolute');
    $(
      '#history-date-container, #slider-button, #history-date, #history-year'
    ).removeClass('animate-end_absolute');
    $('#category-container').addClass('animate-end_absolute');
    $('#category-container').attr('aria-expanded', 'false');
    $('#continue-container, #continue-container-sm').addClass(
      'invisible absolute'
    );
    $('#continue-container-sm, #continue-container').attr(
      'aria-disabled',
      'true'
    );
    $('#history-category').removeClass('hidden');

    timeout = setTimeout(
      () => $('#category-container').addClass('invisible'),
      300
    );
  } else {
    $('#top-panel')
      .removeClass('grid-cols-[150px_1fr_auto]')
      .addClass('grid-cols-3');

    $('#search-container-inside')
      .removeClass('outline-3')
      .addClass('outline-0');

    $('#search-container').children().addClass('animate-start_absolute');
    $('#select-container').addClass('animate-start_absolute');
    $('#select-container').removeClass('animate-end_absolute');
    $('#history-container, #country-select-button').removeClass(
      'animate-start_absolute'
    );
    $('#continue-container, #continue-container-sm').removeClass(
      'invisible absolute'
    );
    $(
      '#slider-button, #history-date, #history-date-container, #history-year'
    ).addClass('animate-end_absolute');
    $('#history-date-container').attr('aria-disabled', 'true');
    $('#history-year').attr('aria-disabled', 'true');
    $('#country-select-list').attr('aria-disabled', 'true');
    $('#category-container').removeClass('animate-end_absolute');
    $(
      '#category-container, #continue-container, #continue-container-sm'
    ).removeClass('invisible');
    $('#history-category').addClass('hidden');

    if (window.innerWidth < 1024) {
      $('#search-container').attr('aria-expanded', 'false');
    }

    if ($('#category-panel').attr('aria-disabled') === 'true') {
      $('#category-panel > *').addClass('invisible');
    }

    if (isDaySliderEnabled) {
      $('#day-slider-container-lg').attr('aria-disabled', 'true');
      $('#day-slider-container-sm').attr('aria-disabled', 'true');
    }
  }

  changeExitButton(true);

  $('#category-container').attr('aria-disabled', disabledDuringHistoryMode);
  $('#history-container')
    .attr('disabled', enabledDuringHistoryMode)
    .attr('aria-disabled', enabledDuringHistoryMode);
  $('#search-container')
    .attr('disabled', disabledDuringHistoryMode)
    .attr('aria-disabled', disabledDuringHistoryMode);
  $('#country-select-button')
    .attr('disabled', enabledDuringHistoryMode)
    .attr('aria-disabled', enabledDuringHistoryMode);
  $('#select-container')
    .attr('disabled', disabledDuringHistoryMode)
    .attr('aria-disabled', disabledDuringHistoryMode);
}

function applyHistoryStyles() {
  map.setFog(historyFog);
}
let pausingTimer;

function addPoiSourceAndLayer(pois, layerId, overridePause = false) {
  clearTimeout(pausingTimer);

  if (!map.getSource('poi-source')) {
    map.addSource('poi-source', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: pois },
    });
  } else {
    map
      .getSource('poi-source')
      .setData({ type: 'FeatureCollection', features: pois });
  }

  let colorArray = [];

  const iconArray = categoryList.flatMap(({ icon, canonical_id, color }) => {
    colorArray.push([canonical_id, color]);

    return [canonical_id, getPoiIconId(icon)];
  });

  const textColor =
    currentBaseLayer === 'Dark'
      ? '#eef0f0'
      : ['match', ['get', 'canonical_id'], ...colorArray.flat(), '#9ea8be'];

  const haloColor = currentBaseLayer === 'Dark' ? '#000000' : '#ffffff';
  const haloWidth = currentBaseLayer === 'Dark' ? 1 : 2.5;

  if (layerId === 'default-pois' && map.getLayer('chosen-pois')) {
    setLayerVisibility('chosen-pois', 'none');
    setLayerVisibility('default-pois', 'visible');

    setLayerVisibility('hovered-country-fill', 'visible');
    setLayerVisibility('chosen-country-fill', 'visible');

    selectedPoi = null;
    pausingTimer = setTimeout(() => pausingPoiSearch(false), 750);

    $('#continue-container').attr('aria-disabled', 'true');
    $('#continue-container-sm').attr('aria-disabled', 'true');

    $('#category-panel > *').attr('aria-checked', 'false');
  }

  if (layerId === 'chosen-pois' && map.getLayer('default-pois')) {
    setLayerVisibility('default-pois', 'none');
    setLayerVisibility('chosen-pois', 'visible');

    if (chosenCountryISO) {
      map.setFeatureState(
        {
          source: 'country-borders',
          sourceLayer: 'country_bordersgeo',
          id: chosenCountryISO,
        },
        { chosen: false }
      );
    }

    if (map.getSource('markers-source')) {
      map.getSource('markers-source').setData({
        type: 'FeatureCollection',
        features: [],
      });
    }

    selectedSearch = null;
    selectedPoi = null;
    pausingPoiSearch(overridePause ? pausePoiSearch : true);

    if (
      $('#continue-container').attr('aria-disabled') === 'true' ||
      $('#continue-container-sm').attr('aria-disabled') === 'true'
    ) {
      $('#continue-container').attr('aria-disabled', 'false');
      $('#continue-container-sm').attr('aria-disabled', 'false');
    }

    currentMarker = null;

    console.log(currentMarker);

    chosenCountryISO = null;

    $('#content-container').animate({ scrollTop: 0 }, 500);

    disableMapInteraction(false);
    changeSelectedSidebarItem(false);
    addPoisToSidebar();

    if (window.innerWidth > 640) {
      expandSidebar(true);
    }

    setLayerVisibility('hovered-country-fill', 'none');
    setLayerVisibility('chosen-country-fill', 'none');

    changeExitButton(false, 'Exit selected points of interest');
  }

  if (!map.getLayer(layerId)) {
    map.addLayer({
      id: layerId,
      type: 'symbol',
      source: 'poi-source',
      slot: 'middle',
      promoteId: 'index',
      minzoom: layerId === 'default-pois' ? 9 : 0,
      layout: {
        'icon-image': [
          'match',
          ['get', 'canonical_id'],
          ...iconArray,
          getPoiIconId('marker-15'),
        ],
        'icon-size': 0.5,
        'text-font': ['Open Sans Regular', 'Arial Unicode MS Regular'],
        'text-size': 13,
        'text-field': ['get', 'name'],
        'text-offset': [0, 0.5],
        'text-anchor': 'top',
      },
      paint: {
        'text-color': textColor,
        'text-halo-color': haloColor,
        'text-halo-width': haloWidth,
        'text-halo-blur': 1,
      },
    });
  }
}

function expandSidebar(enabled) {
  const isPanelExpanded = $('#left-panel').attr('aria-expanded') === 'true';

  if (enabled) {
    if (!isPanelExpanded) {
      $('#left-panel').attr('aria-expanded', 'true');
      $('#menu-icon').removeClass('fa-bars').addClass('fa-minimize');
    }
  } else {
    if (isPanelExpanded) {
      $('#menu-icon').removeClass('fa-minimize').addClass('fa-bars');
      $('#left-panel').attr('aria-expanded', 'false');
    }
  }
}

let clearSidebarTimeout;

function renderSpinner(bgClass, containerClass = '', size = 7) {
  return /*html*/ `<div id='spinner' aria-disabled="true"
    class="aria-disabled:opacity-0 opacity-100 aria-disabled:translate-x-2 translate-x-0 transition-all duration-150 ease-in ${containerClass}">
      <div class='${bgClass}'>
        <div
          class="border-4 rounded-full border-slate-400 border-t-white-300 w-${size} h-${size} animate-spin"
        ></div>
      </div>
  </div>`;
}

function changePanelSpinners(enabled) {
  if (enabled) {
    $('#spinner-panel').attr('aria-disabled', 'false');
    $('#spinner-panel-expanded').attr('aria-disabled', 'false');
  } else {
    $('#spinner-panel-expanded').attr('aria-disabled', 'true');
    $('#spinner-panel').attr('aria-disabled', 'true');
  }
}

function setLayerVisibility(layerId, visibility) {
  if (!map || typeof map.getLayer !== 'function') return;

  try {
    if (!map.getLayer(layerId)) return;
    map.setLayoutProperty(layerId, 'visibility', visibility);
  } catch (err) {
    if (!/Style is not done loading/i.test(String(err))) {
      console.error(`Unable to set visibility for layer ${layerId}:`, err);
    }
  }
}

function setFeatureStateSafe(options, state) {
  if (!map || typeof map.getSource !== 'function') return;

  try {
    if (!map.getSource(options.source)) return;
    map.setFeatureState(options, state);
  } catch (err) {
    if (!/Style is not done loading/i.test(String(err))) {
      console.error('Unable to update feature state:', err);
    }
  }
}

function setMapStyleAndWait(style, options = {}) {
  return new Promise((resolve) => {
    let settled = false;
    let timeoutId;

    const finish = (loaded) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      map.off('style.load', onLoad);
      resolve(loaded);
    };

    const onLoad = () => finish(true);

    map.once('style.load', onLoad);
    timeoutId = setTimeout(() => finish(false), 20000);

    try {
      map.setStyle(style, options);
    } catch (err) {
      console.error('Unable to apply map style:', err);
      finish(false);
    }
  });
}

function updateTopPanelPadding() {
  const topPanel = document.getElementById('top-panel');
  if (!topPanel) return;

  const isHistoryLayout = topPanel.dataset.layout === 'history';
  topPanel.style.paddingLeft = isHistoryLayout
    ? '0px'
    : `${currentMapPaddingLeft}px`;
}

function setMapPaddingLeft(left) {
  const paddingLeft = typeof left === 'number' ? left : parseInt(left, 10) || 0;
  currentMapPaddingLeft = paddingLeft;

  if (typeof map !== 'undefined' && map) {
    map.setPadding({ left: paddingLeft });
  }

  updateTopPanelPadding();
}

function clearSidebarContent() {
  $('#history-category').text('');
  $('#content-results').empty();
  $('#content-title').text('');
  $('#content-subtitle-container').addClass('invisible');
  $('#content-subtitle').text('');
  $('#content-subtitle-extra').empty();
}

function arePoisEqual(pois1, pois2) {
  if (pois1.length !== pois2.length) return false;

  return pois1.every((poi, index) => {
    const prevPoi = pois2[index];

    return (
      poi.properties.name === prevPoi.properties.name &&
      poi.properties.email === prevPoi.properties.email &&
      poi.properties.place_formatted === prevPoi.properties.place_formatted &&
      poi.properties.rating === prevPoi.properties.rating &&
      poi.properties.phone === prevPoi.properties.phone &&
      poi.properties.website === prevPoi.properties.website
    );
  });
}

function addPoisToSidebar(initial = true) {
  if (
    arePoisEqual(currentPois, previousPois) &&
    !$('#content-results').find('#search-content-item').length
  ) {
    return;
  }

  clearSidebarContent();

  if (currentPoiCategory === 'default') {
    $('#content-title').text('Points of Interest');
  } else {
    const category = categoryList.find(
      (cate) => cate.canonical_id === currentPoiCategory
    );

    $('#content-title').text(
      `${category.name}${category.name.slice(-1) === 's' ? '' : 's'}`
    );
  }

  if (currentPoiCategory !== 'default') {
    $('#content-subtitle-extra')
      .append(/*html*/ `<div id='continue-search' title="Continue search when map moves"
          role="button"
          aria-label="Continue search when map moves"
          aria-disabled="${
            pausingPoiSearch ? 'true' : 'false'
          }" class='flex items-center h-7 w-7 justify-center border-2 rounded-md border-red-600/60 bg-gradient-to-r from-blue-300 aria-disabled:border-white-600 border-white-600 via-purple-500 to-pink-500 group'>
          <i
          class="fa-solid fa-expand group-aria-disabled/button:text-slate-800 text-white-300"
        ></i>
        </div>
      `);
  }

  if (!currentPois.length) {
    $('#content-subtitle-container').removeClass('invisible');

    $('#content-subtitle').text(`0 results`);
  } else {
    let poiElements = currentPois
      .map(({ properties }) => {
        if (selectedPoi && selectedPoi === properties.id) return null;

        const { html, count } = renderPoiSidebarItem(properties);

        return {
          html: /*html*/ `<div
            id="poi-content-item"
            data-poi-id="${escapeHtml(properties.id)}"
            aria-hidden="true"
            aria-disabled=${initial ? 'true' : 'false'}
            class="relative w-full overflow-hidden rounded-2xl border border-white/10 bg-[linear-gradient(145deg,rgba(18,23,38,0.94),rgba(25,14,41,0.9))] shadow-[0_12px_28px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.05)] transition-all duration-300 ease-in before:pointer-events-none before:absolute before:inset-0 before:content-[''] before:bg-[radial-gradient(circle_at_top_right,rgba(77,156,255,0.16),transparent_46%)] hover:-translate-y-0.5 hover:border-[rgba(125,175,255,0.4)] hover:shadow-[0_16px_36px_rgba(0,0,0,0.32),0_0_0_1px_rgba(77,156,255,0.12),inset_0_1px_0_rgba(255,255,255,0.07)] mb-3.5 flex scale-100 flex-col gap-2 p-[0.95rem] opacity-100 group aria-disabled:scale-75 aria-disabled:opacity-0"
          >
            ${html}
        </div>`,
          count,
        };
      })
      .filter((poi) => poi)
      .sort((a, b) => b.count - a.count)
      .map((item) => item.html);

    $('#content-results').append(poiElements);

    $('#content-subtitle-container').removeClass('invisible');

    $('#content-subtitle').text(`${currentPois.length} results`);

    if (initial) {
      setTimeout(() => {
        $('[id="poi-content-item"]').attr('aria-disabled', 'false');
      }, 50);
    }
  }
}

let selectedTimer;

function changeSelectedContainerCSS(type) {
  if (type === 'poi') {
    $('#content-chosen')
      .removeClass('outline-[20px]')
      .removeClass('mt-8')
      .removeClass('mb-12')
      .addClass('outline-[40px]')
      .addClass('mt-12')
      .addClass('mb-[4rem]');
  } else {
    $('#content-chosen')
      .removeClass('outline-[40px]')
      .removeClass('mt-12')
      .removeClass('mb-[4rem]')
      .addClass('outline-[20px]')
      .addClass('mt-8')
      .addClass('mb-12');
  }
}

function changeSelectedSidebarItem(enabled, type, item) {
  clearTimeout(selectedTimer);

  let id;

  if (item) {
    id = type === 'poi' ? item.properties.id : item.properties.mapbox_id;
  }

  if (type) {
    changeSelectedContainerCSS(type);
  }

  $('#content-container').animate({ scrollTop: 0 }, 500);

  const alreadyExists =
    $('#content-chosen')
      .find('[data-poi-id]')
      .filter(function () {
        return $(this).attr('data-poi-id') === String(id);
      }).length > 0;

  if (enabled && !alreadyExists) {
    $('#content-chosen').empty();
    $('#content-chosen').attr('aria-disabled', 'false');

    if (type === 'poi') {
      const { html } = renderPoiSidebarItem(item.properties);

      $('#content-chosen').append(/*html*/ `<div
            id="poi-chosen"
            data-poi-id="${escapeHtml(id)}"
            aria-hidden="true"
            aria-disabled="true"
            class="relative w-full overflow-hidden rounded-2xl border border-white/10 bg-[linear-gradient(145deg,rgba(18,23,38,0.94),rgba(25,14,41,0.9))] shadow-[0_12px_28px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.05)] transition-all duration-300 ease-in before:pointer-events-none before:absolute before:inset-0 before:content-[''] before:bg-[radial-gradient(circle_at_top_right,rgba(77,156,255,0.16),transparent_46%)] hover:-translate-y-0.5 hover:border-[rgba(125,175,255,0.4)] hover:shadow-[0_16px_36px_rgba(0,0,0,0.32),0_0_0_1px_rgba(77,156,255,0.12),inset_0_1px_0_rgba(255,255,255,0.07)] border-[rgba(77,156,255,0.72)] bg-[linear-gradient(145deg,rgba(22,30,52,0.98),rgba(34,18,56,0.95))] shadow-[0_18px_42px_rgba(0,0,0,0.38),0_0_0_2px_rgba(77,156,255,0.18),inset_0_1px_0_rgba(255,255,255,0.08)] flex scale-100 flex-col gap-2 p-[0.95rem] opacity-100 group aria-disabled:-translate-x-2 aria-disabled:opacity-0"
          >
            ${html} 
        </div>`);

      selectedTimer = setTimeout(() => {
        $('#poi-chosen').attr('aria-disabled', 'false');
        $('#content-chosen').attr('aria-hidden', 'false');
      }, 50);
    } else {
      const html = renderSearchSidebarItem(item.properties);

      $('#content-chosen').append(/*html*/ `<div
        role="button"
        aria-hidden="true" 
        aria-disabled="true" 
        id="search-chosen" 
        data-poi-id="${escapeHtml(id)}"
        title="Mark result on map"
        aria-label="Mark result on map"
        class="relative w-full overflow-hidden rounded-2xl border border-white/10 bg-[linear-gradient(145deg,rgba(18,23,38,0.94),rgba(25,14,41,0.9))] shadow-[0_12px_28px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.05)] transition-all duration-300 ease-in before:pointer-events-none before:absolute before:inset-0 before:content-[''] before:bg-[radial-gradient(circle_at_top_right,rgba(77,156,255,0.16),transparent_46%)] hover:-translate-y-0.5 hover:border-[rgba(125,175,255,0.4)] hover:shadow-[0_16px_36px_rgba(0,0,0,0.32),0_0_0_1px_rgba(77,156,255,0.12),inset_0_1px_0_rgba(255,255,255,0.07)] border-[rgba(77,156,255,0.72)] bg-[linear-gradient(145deg,rgba(22,30,52,0.98),rgba(34,18,56,0.95))] shadow-[0_18px_42px_rgba(0,0,0,0.38),0_0_0_2px_rgba(77,156,255,0.18),inset_0_1px_0_rgba(255,255,255,0.08)] group mb-3 flex cursor-pointer items-center gap-3 px-3.5 py-3.5 opacity-100 aria-disabled:-translate-x-2 aria-disabled:opacity-0"
      >${html}</div>`);

      selectedTimer = setTimeout(() => {
        $('#search-chosen').attr('aria-disabled', 'false');
        $('#content-chosen').attr('aria-hidden', 'false');
      }, 50);
    }
  }

  if (!enabled) {
    $('#content-chosen').empty();
    $('#content-chosen').attr('aria-disabled', 'true');
  }
}

function getPoiIconName(properties) {
  const icons = {
    hotel: 'fa-hotel',
    museum: 'fa-building-columns',
    restaurant: 'fa-utensils',
    cafe: 'fa-mug-saucer',
    coffee: 'fa-mug-saucer',
    bank: 'fa-piggy-bank',
    hospital: 'fa-hospital',
    park: 'fa-tree',
    supermarket: 'fa-cart-shopping',
    grocery: 'fa-cart-shopping',
    shopping: 'fa-cart-shopping',
    post_office: 'fa-envelope',
  };

  return icons[properties.canonical_id] || 'fa-location-dot';
}

function getPoiIconName(properties) {
  const icons = {
    hotel: 'fa-hotel',
    museum: 'fa-building-columns',
    restaurant: 'fa-utensils',
    cafe: 'fa-mug-saucer',
    coffee: 'fa-mug-saucer',
    bank: 'fa-piggy-bank',
    hospital: 'fa-hospital',
    park: 'fa-tree',
    supermarket: 'fa-cart-shopping',
    grocery: 'fa-cart-shopping',
    shopping: 'fa-cart-shopping',
    post_office: 'fa-envelope',
  };

  return icons[properties.canonical_id] || 'fa-location-dot';
}

function renderPoiSidebarItem(properties) {
  const name = properties.name ?? properties.name_preferred ?? 'Unknown';
  const email = properties.email ?? null;
  const openingHours = properties.opening_hours ?? null;
  const place = properties.place_formatted ?? null;
  const rating = properties.rating ?? null;
  const phone = properties.phone ?? null;
  const website = properties.website ?? null;

  const safeName = escapeHtml(name);
  const safeEmail = email === null ? null : escapeHtml(email);
  const safeOpeningHours = openingHours === null ? null : escapeHtml(openingHours);
  const safePlace = place === null ? null : escapeHtml(place);
  const safeRating = rating === null ? null : escapeHtml(rating);
  const safePhone = phone === null ? null : escapeHtml(phone);
  const safeWebsite = website === null ? null : escapeHtml(website);

  const iconName = getPoiIconName(properties);
  const detailRows = [];

  if (rating) {
    detailRows.push(`<div class="flex min-w-0 items-start gap-2 font-sans text-[0.78rem] leading-[1.42] text-[#ffe29a]" title="Rating: ${safeRating} stars" aria-label="Rating ${safeRating} stars"><i class="fa-solid fa-star mt-[3px] w-4 shrink-0 text-center text-[11px] text-[#ffd166]"></i><span class="break-words">${safeRating} rating</span></div>`);
  }
  if (openingHours) {
    detailRows.push(`<div class="flex min-w-0 items-start gap-2 font-sans text-[0.78rem] leading-[1.42] text-[#c7d2e8]" title="${safeOpeningHours}" aria-label="${safeOpeningHours}"><i class="fa-solid fa-clock mt-[3px] w-4 shrink-0 text-center text-[11px] text-[#8ab8ff]"></i><span class="break-words">${safeOpeningHours}</span></div>`);
  }
  if (phone) {
    detailRows.push(`<div class="flex min-w-0 items-start gap-2 font-sans text-[0.78rem] leading-[1.42] text-[#c7d2e8]" title="Phone number: ${safePhone}" aria-label="Phone number: ${safePhone}"><i class="fa-solid fa-phone mt-[3px] w-4 shrink-0 text-center text-[11px] text-[#8ab8ff]"></i><span class="break-words">${safePhone}</span></div>`);
  }
  if (email) {
    detailRows.push(`<div class="flex min-w-0 items-start gap-2 font-sans text-[0.78rem] leading-[1.42] text-[#c7d2e8]" title="Email address: ${safeEmail}" aria-label="Email address: ${safeEmail}"><i class="fa-solid fa-envelope mt-[3px] w-4 shrink-0 text-center text-[11px] text-[#8ab8ff]"></i><span class="break-words">${safeEmail}</span></div>`);
  }
  if (website) {
    detailRows.push(`<div class="flex min-w-0 items-start gap-2 font-sans text-[0.78rem] leading-[1.42] text-[#c7d2e8]" title="${safeWebsite}" aria-label="${safeWebsite}"><i class="fa-solid fa-globe mt-[3px] w-4 shrink-0 text-center text-[11px] text-[#8ab8ff]"></i><span class="break-words">${safeWebsite}</span></div>`);
  }

  const hasDetails = detailRows.length > 0;

  return {
    html: /*html*/ `
    <div class="relative z-[1] flex items-start gap-3">
      <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[rgba(158,197,255,0.28)] bg-[linear-gradient(145deg,rgba(77,156,255,0.32),rgba(161,0,255,0.24))] text-sm text-[#dfeeff] shadow-[inset_0_1px_0_rgba(255,255,255,0.13)]"><i class="fa-solid ${iconName}"></i></div>
      <div class="min-w-0 flex-1">
        <div id="content-expand" class="flex cursor-pointer items-start justify-between gap-2 pr-8" role="button" aria-label="Toggle POI details">
          <h3 class="m-0 break-words font-title text-[0.98rem] font-semibold leading-[1.35] text-[#f7f9ff]" title="${safeName}" aria-label="${safeName}">${safeName}</h3>
          <span class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-xs text-[#9fb5db] ${hasDetails ? '' : 'invisible'}"><i class="fa-solid fa-caret-right"></i></span>
        </div>
        ${place ? `<p class="mt-1 flex items-start gap-1.5 font-sans text-[0.78rem] leading-[1.42] text-[#aeb9d1]"><i class="fa-solid fa-location-dot mt-[3px] shrink-0 text-[10px] text-blue-200"></i><span>${safePlace}</span></p>` : ''}
      </div>
      <div id="pin-poi" title="Mark on map" aria-label="Mark on map" role="button" class="absolute right-0 top-0 z-10 flex h-7 w-7 cursor-pointer items-center justify-center rounded-[10px] border border-[rgba(143,240,196,0.26)] bg-[rgba(10,22,26,0.72)] text-[#8ff0c4] transition-all duration-150 hover:scale-105 hover:border-[rgba(143,240,196,0.55)] hover:bg-[rgba(18,45,39,0.9)]">
        <i class="fa-solid fa-thumbtack"></i>
      </div>
    </div>
    ${hasDetails ? `<div class="mt-2.5 max-h-[320px] overflow-hidden opacity-100 transition-all duration-300 group-aria-hidden:mt-0 group-aria-hidden:max-h-0 group-aria-hidden:pointer-events-none group-aria-hidden:opacity-0"><div class="grid gap-1.5 border-t border-white/10 pt-2.5">${detailRows.join('')}</div></div>` : ''}
    `,
    count: [email, openingHours, place, rating, phone, website].filter(
      (val) => val !== null
    ).length,
  };
}

function formatEventDate(event) {
  const { event_day, event_month } = event;

  let date = new Date(2024, event_month - 1, event_day);

  let day = event_day;
  let suffix =
    day % 10 === 1 && day !== 11
      ? 'st'
      : day % 10 === 2 && day !== 12
        ? 'nd'
        : day % 10 === 3 && day !== 13
          ? 'rd'
          : 'th';

  let month = date.toLocaleString('en-GB', { month: 'long' });

  return `${day}${suffix} ${month}`;
}

function renderHistoricalEventItem(event) {
  const { event_year, thumbnail, title, latitude, longitude, id } = event;

  const currentlySelected =
    selectedHistoricalEvent &&
    String(selectedHistoricalEvent.id) === String(id);

  const noCoords = latitude == null || longitude == null;

  let formattedYear =
    event_year < 0 ? `${Math.abs(event_year)} BC` : `${event_year}`;

  const safeTitle = escapeHtml(title);
  const safeId = escapeHtml(id);
  const safeYear = escapeHtml(formattedYear);
  const safeThumbnail = escapeUrl(thumbnail, 'libs/css/assets/history-fallback.jpg');

  return /*html*/ `
  <div class="relative z-[1] flex items-center justify-between gap-3">
    <div class="inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/30 px-2.5 py-1">
      <i class="fa-solid fa-calendar-days text-xs text-blue-200"></i>
      <span class="font-title text-sm font-semibold tracking-wide text-white-200">${safeYear}</span>
    </div>
    <div id='event-select-button'
      data-event-id="${safeId}"
      aria-disabled="${noCoords ? 'true' : 'false'}"
      role='button'
      aria-label='Highlight event and change time'
      title='Highlight event and change time'
      class='relative ${currentlySelected ? 'hidden' : 'block'} z-[25] overflow-hidden rounded-lg border border-white/15 bg-gradient-to-r from-blue-300 via-purple-500 to-pink-500 px-3 py-1.5 font-abel text-sm text-white-50 shadow-[0_6px_18px_rgba(77,156,255,0.25)] transition-transform duration-150 hover:-translate-y-0.5 aria-disabled:cursor-default group/button'>
      <span>Time travel</span>
      <div class='absolute inset-0 z-30 h-full w-full rounded-lg bg-slate-700/0 transition-colors group-hover/event:group-aria-disabled/button:bg-slate-700/60 group-aria-disabled/button:hover:bg-slate-700/40'></div>
    </div>
  </div>
  <div class="relative z-[1] mt-3 flex gap-3">
    <div class="h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black/40 xs:w-28">
      <img class="h-full w-full object-cover" src='${safeThumbnail}' alt="Event thumbnail" />
    </div>
    <div class="min-w-0 flex-1">
      <p class="font-abel text-[1.05rem] leading-[1.55] text-white-100 xs:text-[1.15rem]">${safeTitle}</p>
    </div>
  </div>
  `;
}

function addHistoricalEventsToSidebar(events) {
  if ($('#history-category').text() !== 'Historical Events') {
    $('#history-category').text('Historical Events');
  }

  $('#content-container').animate({ scrollTop: 0 }, 500);

  $('#content-chosen').empty();

  $('#content-chosen').attr('aria-disabled', 'true');

  const eventList = normalizeHistoricalEvents(events);

  if (!eventList.length) {
    $('#content-results').empty();
    $('#content-subtitle-container').removeClass('invisible');
    $('#content-subtitle').text('0 results');
    return;
  }

  const sortedHtmlEvents = eventList.map((event) => {
    const html = renderHistoricalEventItem(event);

    const noCoords = event.latitude == null || event.longitude == null;

    return /*html*/ `
      <div aria-disabled="${noCoords ? 'true' : 'false'}" class='group/whole relative mb-4'>
        ${
          noCoords
            ? `<div class='pointer-events-none absolute right-0 top-0 z-20 max-w-28 translate-y-0 rounded-xl border border-white/10 bg-black/85 p-2 font-title text-xs font-light uppercase text-white-300 opacity-0 transition-all duration-150 ease-out group-aria-disabled/whole:group-hover/whole:-translate-y-14 group-aria-disabled/whole:group-hover/whole:opacity-100'>Coordinates unknown</div>`
            : ''
        }
        <div id='event-content-item' data-event-id="${escapeHtml(event.id)}"
          aria-disabled='true'
          class='group/event relative flex translate-x-0 flex-col overflow-hidden rounded-2xl border border-white/10 bg-[linear-gradient(145deg,rgba(18,23,38,0.94),rgba(25,14,41,0.9))] p-3.5 opacity-100 shadow-[0_12px_28px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.05)] transition-all duration-300 ease-in before:pointer-events-none before:absolute before:inset-0 before:content-[''] before:bg-[radial-gradient(circle_at_top_right,rgba(161,0,255,0.16),transparent_48%)] group-hover/whole:border-[rgba(125,175,255,0.4)] group-hover/whole:shadow-[0_16px_36px_rgba(0,0,0,0.32),0_0_0_1px_rgba(77,156,255,0.12),inset_0_1px_0_rgba(255,255,255,0.07)] aria-disabled:-translate-x-2 aria-disabled:opacity-0'>
          <div class='pointer-events-none absolute inset-0 z-20 flex scale-110 items-center justify-center rounded-2xl bg-white-800/30 opacity-0 transition-all duration-150 ease-out group-aria-disabled/whole:group-hover/whole:scale-100 group-aria-disabled/whole:group-hover/whole:opacity-100'>
            <img class='w-24 opacity-30' src='libs/css/assets/error_icon.svg' alt='' />
          </div>
          ${html}
        </div>
      </div>`;
  });

  const eventDateFormatted = formatEventDate(eventList[0]);

  if ($('#content-title').text() !== `${eventDateFormatted}`) {
    $('#content-title').text(`${eventDateFormatted}`);
  }

  $('#content-results').empty();
  $('#content-results').append(sortedHtmlEvents);

  setTimeout(() => {
    $('[id="event-content-item"]').attr('aria-disabled', 'false');
  }, 50);
}

async function createChosenEventPopup() {
  eventPopup = new mapboxgl.Popup({
    offset: popupOffsets,
    anchor: 'center',
    closeButton: false,
    closeOnClick: false,
    className: `country_popup  lg:!max-w-3xl md:!max-w-2xl sm:!max-w-lg xs:!max-w-[23rem] !max-w-sm !w-full`,
  });

  const {
    title,
    event_year,
    event_day,
    event_month,
    latitude,
    longitude,
    thumbnail,
  } = selectedHistoricalEvent;

  let formattedYear =
    event_year < 0 ? `${Math.abs(event_year)} BC` : `${event_year}`;

  const month = String(event_month).padStart(2, '0');

  const url = escapeUrl(await loadImageManually(thumbnail), 'libs/css/assets/history-fallback.jpg');
  const safeTitle = escapeHtml(title);

  eventPopup.setHTML(/*html*/ `
    <div class='grid grid-cols-[repeat(auto-fit,_minmax(250px,_1fr))] transition-all duration-300 gap-3 items-center'>
      <div class='flex  md:border-b-0 border-b p-2 aspect-[2/1] h-full overflow-hidden w-full self-start relative border-white-50'>
        <img src="${url}" class=' w-full object-contain relative rounded-md ease-in-out' >
      </div>      
      <div class='flex flex-col gap-3'>
        <div class='font-abel font-semibold text-xl'>${safeTitle}</div>
        <table class='border-0 w-full overflow-x-auto table-fixed'>
          <tbody>
            <tr class='group'>
              <th class='group-odd:bg-purple-800/60 group-even:bg-black/60 font-title font-bold text-sm xs:text-lg sm:text-xl rounded-l-md'>Day</th>
              <td class='font-sans font-medium text-xs xs:text-sm sm:text-lg text-center rounded-r-md'>${escapeHtml(event_day)}
              </td>
            </tr>
            <tr class='group'>
              <th class='group-odd:bg-purple-800/60 group-even:bg-black/60 font-title font-bold text-sm xs:text-lg sm:text-xl rounded-l-md'>Month</th>
              <td class='font-sans font-medium text-xs xs:text-sm sm:text-lg text-center rounded-r-md'>${escapeHtml(month)}</td>
            </tr>
            <tr class='group'>
              <th class='group-odd:bg-purple-800/60 group-even:bg-black/60 font-title font-bold text-sm xs:text-lg sm:text-xl rounded-l-md'>Year</th>
              <td class='font-sans font-medium text-xs xs:text-sm sm:text-lg text-center rounded-r-md'>${escapeHtml(formattedYear)}</td>
            </tr>
            <tr class='group'>
              <th class='group-odd:bg-purple-800/60 group-even:bg-black/60 font-title font-bold text-sm xs:text-lg sm:text-xl rounded-l-md'>Latitude</th>
              <td class='font-sans font-medium text-xs xs:text-sm sm:text-lg text-center rounded-r-md'>${escapeHtml(latitude)}</td>
            </tr>
            <tr class='group'>
              <th class='group-odd:bg-purple-800/60 group-even:bg-black/60 font-title font-bold text-sm xs:text-lg sm:text-xl rounded-l-md'>Longitude</th>
              <td class='font-sans font-medium text-xs xs:text-sm sm:text-lg text-center rounded-r-md'>${escapeHtml(longitude)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    `);

  map.once('moveend', () => {
    const { lng, lat } = map.getCenter();

    eventPopup.setLngLat([lng, lat]).addTo(map);

    disableMapInteraction(false);
    disableAllButtons = false;
  });
}

async function changeYearAndMapEvent(event) {
  const { event_year, event_date, id } = event;
  const latitude = Number(event.latitude);
  const longitude = Number(event.longitude);

  if (
    event.latitude == null ||
    event.longitude == null ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    selectedHistoricalEvent = null;
    return;
  }

  disableAllButtons = true;
  disableMapInteraction(true);
  changePanelSpinners(true);
  expandSidebar(false);
  removeAllButtons(true);

  let zoom = 2;

  if (map.getZoom() <= 2) zoom = map.getZoom() - 0.5;

  await new Promise((resolve) => setTimeout(() => resolve()), 500);

  await flyToPromise({
    speed: 0.5,
    zoom,
    duration: 1500,
  });

  await animateFog(map.getFog(), selectedEventFog, 1500);

  try {
    map.filterByDate(event_date);

    changeExitButton(false, `Exit selected event from ${event_date}`);

    removeMarkers();

    const selectedMarker = new mapboxgl.Marker()
      .setLngLat([longitude, latitude])
      .addTo(map);

    let formattedYear =
      event_year < 0 ? `${Math.abs(event_year)} BC` : `${event_year}`;

    $('#history-year').text(formattedYear);

    await createChosenEventPopup();

    if (window.innerWidth >= 640) {
      $('#history-year').attr('aria-disabled', 'false');
      $('#history-year').removeClass('animate-end_absolute');
    }

    addHistoricalEventsToSidebar([selectedHistoricalEvent]);

    $('#content-subtitle').text(`Year ${event_year}`);
    $('#content-subtitle-container').removeClass(`invisible`);

    selectedMarker.getElement().addEventListener('mouseenter', () => {
      selectedMarker.getElement().style.cursor = 'pointer';
    });

    selectedMarker.getElement().addEventListener('mouseleave', () => {
      selectedMarker.getElement().style.cursor = '';
    });

    $(selectedMarker.getElement()).on('click', async () => {
      if (disableAllButtons) return;

      changePanelSpinners(true);
      disableAllButtons = true;
      disableMapInteraction(true);

      try {
        if (!eventPopup) {
          await createChosenEventPopup();
        }

        await flyToPromise({
          center: [longitude, latitude],
          speed: 0.5,
          zoom: 3.5,
          duration: 2000,
        });
      } catch (err) {
        console.error('Unable to focus historical event:', err);
      } finally {
        disableAllButtons = false;
        disableMapInteraction(false);
        changePanelSpinners(false);
      }
    });

    setTimeout(async () => {
      await flyToPromise({
        center: [longitude, latitude],
        speed: 0.5,
        zoom: 3.5,
        duration: 2000,
      });

      changePanelSpinners(false);

      removeAllButtons(false);
    }, 1000);
  } catch (err) {
    console.log(err);
    selectedHistoricalEvent = null;
    addErrorToMap('Problem changing map date - try again');
    disableMapInteraction(false);
    disableAllButtons = false;
    removeAllButtons(false);
    changePanelSpinners(false);

    await animateFog(map.getFog(), historyFog, 1500);

    await createMarkersFromHistoricalEvents(historicalEvents);
    addHistoricalEventsToSidebar(historicalEvents);
    expandSidebar(true);
  }
}

function removeMarkers() {
  $('.mapboxgl-marker').each(function () {
    $(this).remove();
  });

  historyMarkerGroup = [];
}

function toggleMarkers(id) {
  historyMarkerGroup.forEach((marker) => {
    if (+$(marker._element).attr('data-event-id') !== id) {
      marker.getElement().style.display = 'none';
    } else {
      marker.getElement().style.display = 'block';
    }
  });
}

function pausingPoiSearch(paused) {
  if (paused) {
    pausePoiSearch = true;

    $('#continue-search').attr('aria-disabled', 'true');
    $('#continue-search-map').attr('aria-disabled', 'true');
    $('#continue-search-map-sm').attr('aria-disabled', 'true');
  } else {
    pausePoiSearch = false;

    $('#continue-search').attr('aria-disabled', 'false');
    $('#continue-search-map').attr('aria-disabled', 'false');
    $('#continue-search-map-sm').attr('aria-disabled', 'false');
  }
}

function renderSearchSidebarItem(properties) {
  const typeIcons = {
    poi: 'fa-map-location-dot',
    address: 'fa-location-dot',
    street: 'fa-road',
    place: 'fa-city',
    locality: 'fa-city',
    country: 'fa-flag',
    region: 'fa-map',
    district: 'fa-map',
  };

  const featureType = properties.feature_type || 'place';
  const iconName = typeIcons[featureType] || 'fa-location-dot';

  return /*html*/ `
    <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[rgba(158,197,255,0.28)] bg-[linear-gradient(145deg,rgba(77,156,255,0.32),rgba(161,0,255,0.24))] text-sm text-[#dfeeff] shadow-[inset_0_1px_0_rgba(255,255,255,0.13)]"><i class="fa-solid ${iconName}"></i></div>
    <div class="relative z-[1] min-w-0 flex-1">${createFeatureNameForResults(properties, false)}</div>
    <span class="relative z-[1] flex h-5 w-5 shrink-0 items-center justify-center text-[0.65rem] text-[#8ea1c2] opacity-55 transition-all group-hover:translate-x-0.5 group-hover:text-[#cfe2ff] group-hover:opacity-100"><i class="fa-solid fa-chevron-right"></i></span>
  `;
}

function addMarkersSourceAndLayer(features) {
  if (!map.getSource('markers-source')) {
    map.addSource('markers-source', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: features,
      },
    });
  } else {
    map.getSource('markers-source').setData({
      type: 'FeatureCollection',
      features: features,
    });
  }

  if (!map.getLayer('modern-markers-layer')) {
    map.addLayer({
      id: 'modern-markers-layer',
      type: 'symbol',
      slot: 'top',
      source: 'markers-source',
      layout: {
        'symbol-sort-key': 1,
        'icon-allow-overlap': true,
        'text-allow-overlap': true,
        'icon-image': 'custom-marker',
        'icon-size': 1,
        'symbol-z-order': 'source',
      },
      paint: {
        'icon-color': 'rgb(168, 85, 247)',
      },
    });
  }
}

let flyToTimer;
let fitBoundsTimer;

function flyToDelayed(options) {
  clearTimeout(flyToTimer);
  clearTimeout(fitBoundsTimer);

  flyToTimer = setTimeout(() => {
    map.flyTo(options);
  }, 50);
}

function fitBoundsDelayed(options) {
  clearTimeout(flyToTimer);
  clearTimeout(fitBoundsTimer);

  fitBoundsTimer = setTimeout(() => {
    map.fitBounds(options);
  }, 50);
}

function activateCategoryButton() {
  let matchingCategory = categoryPanelButtons.find((button) => {
    const category = button.replace('#', '').split('-')[0];
    return category === currentPoiCategory;
  });

  $('#category-panel > *').attr('aria-checked', 'false');

  if (matchingCategory) {
    $(matchingCategory).attr('aria-checked', 'true');
  }
}

async function retrieveAndApplyIcons(token) {
  const spriteUrl = `https://api.mapbox.com/styles/v1/mapbox/streets-v12/sprite${
    window.devicePixelRatio > 1 ? '@2x' : ''
  }`;

  if (!map.hasImage('custom-marker')) {
    map.loadImage(
      'https://docs.mapbox.com/mapbox-gl-js/assets/custom_marker.png',
      (error, image) => {
        if (error) {
          console.error('Unable to load custom marker image:', error);
          return;
        }

        if (image && !map.hasImage('custom-marker')) {
          map.addImage('custom-marker', image, { sdf: true });
        }
      }
    );
  }

  const [spriteJson, spriteImage] = await Promise.all([
    $.ajax({
      url: `${spriteUrl}.json?access_token=${token}`,
      method: 'GET',
      dataType: 'json',
    }),
    new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'Anonymous';
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = `${spriteUrl}.png?access_token=${token}`;
    }),
  ]);

  Object.keys(spriteJson).forEach((iconName) => {
    const icon = spriteJson[iconName];
    const imageName = getPoiIconId(iconName);
    try {
      if (map.hasImage(imageName)) return;

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      canvas.width = icon.width;
      canvas.height = icon.height;

      ctx.drawImage(
        spriteImage,
        icon.x,
        icon.y,
        icon.width,
        icon.height,
        0,
        0,
        icon.width,
        icon.height
      );

      const iconImage = ctx.getImageData(0, 0, icon.width, icon.height);

      map.addImage(imageName, iconImage, {
        sdf: icon.sdf || false,
      });
    } catch (error) {
      console.error(`Error adding icon ${iconName}:`, error);
    }
  });
}

function zoomForFeatureType(feature_type) {
  if (feature_type === 'country') {
    return 5;
  }

  if (feature_type === 'region') {
    return 7;
  }

  if (
    feature_type === 'poi' ||
    feature_type === 'street' ||
    feature_type === 'place'
  ) {
    return 12;
  }

  return 10;
}

async function getSearchResults(value) {
  let proximity = 'ip';

  if (
    mostRecentLocation &&
    mostRecentLocation.latitude &&
    mostRecentLocation.longitude
  ) {
    proximity = `${mostRecentLocation.longitude},${mostRecentLocation.latitude}`;
  }

  try {
    const { data } = await $.ajax({
      url: `/api/mapboxgljs/search?q=${encodeURIComponent(value)}&proximity=${encodeURIComponent(proximity)}&endpoint=forward`,
      method: 'GET',
      dataType: 'json',
    });

    console.log(data);

    searchTerm = value;

    $('#search-normal').children().remove();

    if (data.length) {
      searchResults = [];

      data.forEach((results, i) => {
        searchResults.push(results);

        const popoutName = createFeatureNameForResults(
          results.properties,
          true
        );

        $('#search-normal').append(
          /*html*/
          `<div  id='search-normal-item' class='flex group hover:bg-sky-400
           px-1 items-baseline gap-1 odd:bg-transparent even:bg-white-200' data-value=${i}>
          <i class="fa-solid fa-location-dot  group-hover:text-purple-500 text-[10px] text-slate-400"></i>
          <span class='text-sm truncate group-hover:*:text-white-50'>${popoutName}</span>
          </div>`
        );
      });

      if (!selectedPoi && currentPoiCategory === 'default') {
        appendSearchResults(data);
      }
    } else {
      if (!selectedPoi && currentPoiCategory === 'default') {
        appendSearchResults(data);
      }
    }
  } catch (err) {
    throw err;
  }
}

function appendSearchResults(results) {
  clearSidebarContent();

  $('#content-chosen').empty();

  const title = `'${searchTerm}'`;

  $('#content-title').text(title);

  $('#content-subtitle-container').removeClass('invisible');

  if (results.length) {
    if (selectedSearch) {
      const result = results.find(
        (res) => res.properties.mapbox_id === selectedSearch
      );

      changeSelectedSidebarItem(true, 'search', result);
    }

    const searchElements = results
      .map((res) => {
        if (selectedSearch && selectedSearch === res.properties.mapbox_id) {
          return null;
        }

        console.log(res);

        const html = renderSearchSidebarItem(res.properties);

        return /*html*/ `<div
            role="button"
            aria-disabled='true'
            id="search-content-item"
            data-poi-id="${escapeHtml(res.properties.mapbox_id)}"
            title="Mark result on map"
            aria-label="Mark result on map"
            class="relative w-full overflow-hidden rounded-2xl border border-white/10 bg-[linear-gradient(145deg,rgba(18,23,38,0.94),rgba(25,14,41,0.9))] shadow-[0_12px_28px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.05)] transition-all duration-300 ease-in before:pointer-events-none before:absolute before:inset-0 before:content-[''] before:bg-[radial-gradient(circle_at_top_right,rgba(77,156,255,0.16),transparent_46%)] hover:-translate-y-0.5 hover:border-[rgba(125,175,255,0.4)] hover:shadow-[0_16px_36px_rgba(0,0,0,0.32),0_0_0_1px_rgba(77,156,255,0.12),inset_0_1px_0_rgba(255,255,255,0.07)] group mb-3 flex scale-100 cursor-pointer items-center gap-3 px-3.5 py-3.5 opacity-100 aria-disabled:scale-75 aria-disabled:opacity-0"
          >
          ${html}
          </div>`;
      })
      .filter((item) => item);

    $('#content-results').append(searchElements);

    $('#content-subtitle').text(`${searchResults.length} results`);

    setTimeout(() => {
      $('[id="search-content-item"]').attr('aria-disabled', 'false');
    }, 50);
  } else {
    $('#content-subtitle').text(`0 results`);
  }
}

function createFeatureNameForResults(feature, popout) {
  const { name, feature_type, full_address, place_formatted, name_preferred } =
    feature;

  const safeName = escapeHtml(name);
  const safeFullAddress = escapeHtml(full_address);
  const safePlaceFormatted = escapeHtml(place_formatted);
  const safeNamePreferred = escapeHtml(name_preferred);

  let title = '';
  let subtitle = '';

  if (feature_type === 'poi') {
    title = safeName;
    subtitle = safeFullAddress;
  } else if (feature_type === 'address') {
    title = safeFullAddress;
  } else if (
    feature_type === 'street' ||
    feature_type === 'place' ||
    feature_type === 'locality'
  ) {
    title = safeNamePreferred || safeName;
    subtitle = safePlaceFormatted;
  } else if (feature_type === 'country') {
    title = safeName;
  } else if (feature_type === 'region' || feature_type === 'district') {
    title = safeName;
    subtitle = safePlaceFormatted || safeNamePreferred;
  } else {
    title = safePlaceFormatted || safeNamePreferred;
  }

  if (popout) {
    return subtitle
      ? `<span class="font-semibold">${title}</span><span class="text-slate-500"> · ${subtitle}</span>`
      : `<span class="font-semibold">${title}</span>`;
  }

  const label = String(feature_type || 'place')
    .replace(/_/g, ' ')
    .replace(/^./, (char) => char.toUpperCase());

  return /*html*/ `
    <div class="mb-0.5 font-title text-[0.56rem] font-semibold uppercase tracking-[0.15em] text-[#8ab8ff]">${escapeHtml(label)}</div>
    <div class="break-words font-title text-[0.94rem] font-semibold leading-[1.35] text-[#f7f9ff]">${title || 'Unknown place'}</div>
    ${subtitle ? `<div class="mt-1 break-words font-sans text-[0.77rem] leading-[1.42] text-[#aeb9d1]">${subtitle}</div>` : ''}
  `;
}

async function returnToDefaultHistoryMap() {
  expandSidebar(false);

  if (selectedHistoricalEvent) {
    try {
      map.filterByDate('2013-01-01');

      eventPopup.remove();
      eventPopup = null;

      await animateFog(map.getFog(), historyFog, 1500);

      const isDaySliderEnabled =
        $('#day-slider-container-lg').attr('aria-disabled') === 'false' ||
        $('#day-slider-container-sm').attr('aria-disabled') === 'false';

      $('#history-year').attr('aria-disabled', 'true');
      $('#history-year').addClass('animate-end_absolute');

      selectedHistoricalEvent = null;
    } catch (err) {
      addErrorToMap('Problem loading map - try again');
      console.log(err);
      return;
    }
  }

  removeMarkers();

  historicalEvents = [];

  clearSidebarContent();

  setLayerVisibility('hovered-country-fill', 'visible');
  setLayerVisibility('hovered-country-line', 'visible');
  setLayerVisibility('chosen-country-fill', 'visible');
  setLayerVisibility('chosen-country-line', 'visible');
}

async function getHistoryOfCountry(country) {
  try {
    const { data } = await $.ajax({
      url: `/api/wikipedia/country_history?country=${encodeURIComponent(country)}`,
      dataType: 'json',
      method: 'GET',
    });

    return data;
  } catch (err) {
    throw err;
  }
}

async function flyToPromise(options) {
  return new Promise((resolve) => {
    map.once('moveend', () => {
      resolve();
    });

    try {
      map.flyTo(options);
    } catch (err) {
      console.error('Unable to fly to location:', err);
      resolve();
    }
  });
}

async function fitBoundsPromise(options) {
  return new Promise((resolve) => {
    map.once('moveend', () => {
      resolve();
    });

    map.fitBounds(options);
  });
}

function disableMapInteraction(disable) {
  if (disable) {
    map.dragPan.disable();
    map.scrollZoom.disable();
    map.boxZoom.disable();
    map.dragRotate.disable();
    map.keyboard.disable();
    map.doubleClickZoom.disable();
    map.touchZoomRotate.disable();
  } else {
    map.dragPan.enable();
    map.scrollZoom.enable();
    map.boxZoom.enable();
    map.dragRotate.enable();
    map.keyboard.enable();
    map.doubleClickZoom.enable();
    map.touchZoomRotate.enable();
  }
}

let exitButtonTimer;

function changeExitButton(disabled, title = '') {
  clearTimeout(exitButtonTimer);

  if (disabled) {
    $('#exit-container').attr('aria-disabled', 'true');
    $('#exit-button').attr('title', title);
    $('#exit-button').attr('aria-label', title);

    exitButtonTimer = setTimeout(() => {
      $('#exit-container').addClass('invisible');
      $('#exit-button').addClass('invisible');
    }, 300);
  } else {
    $('#exit-container').removeClass('invisible');
    $('#exit-button').removeClass('invisible');

    $('#exit-container').attr('aria-disabled', 'false');
    $('#exit-button').attr('title', title);
    $('#exit-button').attr('aria-label', title);
  }
}

let erroring = false;

function addErrorToMap(errorMessage) {
  if (erroring) return;

  erroring = true;

  $('#error-map').attr('aria-disabled', 'false').addClass('animate-wiggle');
  $('#error-map').text(errorMessage);

  setTimeout(() => {
    $('#error-map').removeClass('animate-wiggle');

    errorMapTimer = removeErrorFromMap();
  }, 1000);
}

function removeErrorFromMap(withTimeout = true) {
  return setTimeout(
    () => {
      erroring = false;

      $('#error-map').attr('aria-disabled', 'true');
    },
    withTimeout ? 3000 : 0
  );
}

function removeAllButtons(disable) {
  $('#left-panel').attr('aria-disabled', `${disable}`);
  $('#right-panel').attr('aria-disabled', `${disable}`);
  $('#top-panel').attr('aria-disabled', `${disable}`);
}

async function animateFog(startProps, endProps, duration) {
  return new Promise((resolve) => {
    const startTime = performance.now();

    function animate(currentTime) {
      const elapsedTime = currentTime - startTime;
      const progress = Math.min(elapsedTime / duration, 1);

      const currentProps = {};
      for (const key in endProps) {
        if (Array.isArray(endProps[key])) {
          currentProps[key] = endProps[key].map((endValue, index) => {
            const startArray = startProps?.[key];
            let startValue = Array.isArray(startArray)
              ? startArray[index]
              : undefined;

            if (typeof startValue !== 'number') {
              startValue = key === 'range' ? [0.5, 10][index] : endValue;
            }

            return startValue + (endValue - startValue) * progress;
          });
        } else if (typeof endProps[key] === 'number') {
          const startValue =
            typeof startProps?.[key] === 'number'
              ? startProps[key]
              : endProps[key];
          currentProps[key] =
            startValue + (endProps[key] - startValue) * progress;
        } else {
          currentProps[key] = endProps[key];
        }
      }

      map.setFog(currentProps);

      if (progress < 1) {
        requestAnimationFrame(animate);
      } else {
        resolve();
      }
    }

    requestAnimationFrame(animate);
  });
}
