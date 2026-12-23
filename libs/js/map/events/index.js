/// <reference path="../../jquery.js" />

let moveTimer;

mapPromise.then((map) => {
  map.on("error", async (e) => {
    if (
      e.error &&
      (e.error.status === 401 || e.error.message.includes("access token"))
    ) {
      await getToken();

      if (e.source) {
        map.removeSource(e.source.id);
        map.addSource(e.source.id, e.source);
      }

      map.triggerRepaint();
    }
  });

  $(window).on("resize", function () {
    if ($("#left-panel").attr("aria-expanded") === "true") {
      if (window.innerWidth >= 1024) {
        setMapPaddingLeft(464);
      } else if (window.innerWidth >= 424) {
        setMapPaddingLeft(420);
      } else if (window.innerWidth <= 424) {
        setMapPaddingLeft(0);
      }
    }

    if (window.innerWidth <= 424) {
      if ($("#left-panel").attr("aria-hidden") === "true") {
        setMapPaddingLeft(0);
      } else {
        setMapPaddingLeft(80);
      }
    }

    if (window.innerWidth <= 768) {
      $("#search-container").attr("aria-expanded", "false");
    } else {
      $("#search-container").attr("aria-expanded", "true");
    }
  });

  $(document).on("click", (e) => {
    const searchContainer = $("#search-container");
    const countrySelect = $("#country-select-button");

    if (
      !searchContainer.is(e.target) &&
      searchContainer.has(e.target).length === 0
    ) {
      $("#search-popout").attr("aria-disabled", "true");
      $("#search-container-inside")
        .removeClass("outline-3")
        .addClass("outline-0");

      if (window.innerWidth <= 768) {
        $("#search-container").attr("aria-expanded", "false");
      }
    }

    if (
      !countrySelect.is(e.target) &&
      countrySelect.has(e.target).length === 0
    ) {
      $("#country-select-list").attr("aria-disabled", "true");
    }
  });

  map.on("zoom", () => {
    const zoom = map.getZoom();

    const disabled = zoom <= map.getMinZoom() + 0.0001 ? "true" : "false";

    $("#zoom-out").attr("disabled", disabled).attr("aria-disabled", disabled);

    if (disabled === "true") {
      map.stop();
    }

    if (zoom >= 1.7 && historyMode) {
      $(".day-slider-bg").css("--bg-range", "rgb(0,0,0,.2)");
    }
    if (zoom < 1.7 && historyMode) {
      $(".day-slider-bg").css("--bg-range", "rgb(0,0,0,0)");
    }
  });

  map.on("move", async () => {
    if (historyMode || pausePoiSearch) return;

    const zoom = map.getZoom();

    const currentPoiLayer =
      currentPoiCategory === "default" ? "default-pois" : "chosen-pois";

    clearTimeout(moveTimer);

    if (
      (currentPoiLayer === "default-pois" && zoom >= 9) ||
      currentPoiLayer === "chosen-pois"
    ) {
      moveTimer = setTimeout(async () => {
        const bounds = map.getBounds();

        await appendLocationToCategoryOption();

        if (
          currentPoiLayer === "chosen-pois" &&
          $("#spinner-panel").attr("aria-disabled") === "false"
        ) {
          changePanelSpinners(true);
        }

        try {
          const newPois = await getOverpassPois(bounds, currentPoiCategory);

          previousPois = [...currentPois];
          currentPois = newPois;

          if (currentPoiLayer === "chosen-pois") {
            changePanelSpinners(false);
            addPoiSourceAndLayer(newPois, currentPoiLayer, true);
            return;
          }

          addPoiSourceAndLayer(newPois, currentPoiLayer);
        } catch (err) {
          addErrorToMap('Problem fetching POIs');
        }
      }, 800);
    }
  });

  map.on("style.load", async () => {
    try {
      const token = await getToken();

      const currentPoiLayer =
        currentPoiCategory === "default" ? "default-pois" : "chosen-pois";

      await applyCountryLayers();

      if (!historyMode) {
        if (currentBaseLayer === "Dark") {
          nightNavStyles(map);
        } else {
          map.setConfigProperty("basemap", "showPointOfInterestLabels", false);
          map.setFog({
            color: "rgb(11, 11, 25)",
            "high-color": "rgb(36, 92, 223)",
            "horizon-blend": 0.02,
            "space-color": "rgb(11, 11, 25)",
            "star-intensity": 0.6,
          });
        }

        const pois = currentPois.length ? currentPois : [];

        await retrieveAndApplyIcons(token);
        addMarkersSourceAndLayer([currentMarker]);
        addPoiSourceAndLayer(pois, currentPoiLayer);
      }
    } catch (err) {
      console.error("Unable to finish applying map style:", err);
    }
  });

  map.on("sourcedata", async (e) => {
    if (e.isSourceLoaded && e.source.type === "raster-dem") {
      await getToken();
    }
  });

  map.on("click", "hovered-country-fill", async (e) => {
    if (disableAllButtons) return;

    clearTimeout(wikipediaTimer);

    disableAllButtons = true;
    changePanelSpinners(true);
    disableMapInteraction(true);
    expandSidebar(false);

    if (chosenCountryISO) {
      updateChosenCountryState();
    }

    const iso_a2 = e.features[0].properties.iso_a2;
    let historyInfo;

    if (historyMode) {
      try {
        historyInfo = await getHistoryOfCountry(e.features[0].properties.name);
      } catch (err) {
        console.log(err);
      }
    }

    try {
      updateChosenCountryState(iso_a2);

      const countryInfo = await getCountryDataAndFitBounds(iso_a2);

      if (historyMode) {
        await createHistoryCountryPopup(
          historyInfo,
          countryInfo.restCountries.flag,
        );
      } else {
        await createModernCountryPopup(countryInfo);
      }
    } catch (err) {
      updateChosenCountryState();
      disableMapInteraction(false);
      addErrorToMap("Error retrieving country details");
    } finally {
      disableAllButtons = false;
      changePanelSpinners(false);
    }
  });

  map.on("click", ["chosen-pois", "default-pois"], (e) => {
    if (disableAllButtons) return;

    flyToDelayed({
      center: [e.lngLat.lng, e.lngLat.lat],
      speed: 0.5,
      curve: 2,
      zoom: 14,
      duration: 2000,
    });

    let newId = e.features[0].properties.id;

    if (selectedPoi === newId) return;

    $("#content-chosen").attr("aria-hidden", "true");

    clearTimeout(timeout);

    expandSidebar(true);

    const exitEnabled = $("#exit-container").attr("aria-disabled") === "false";

    pausingPoiSearch(true);

    selectedPoi = e.features[0].properties.id;
    selectedSearch = null;

    const poi = currentPois.find((poi) => poi.properties.id === newId);

    addMarkersSourceAndLayer([poi]);

    setLayerVisibility('modern-markers-layer', 'visible');

    map.moveLayer("modern-markers-layer");

    currentMarker = poi;

    let poiType = categoryList
      .find((cate) => poi.properties.canonical_id === cate.canonical_id)
      .name.toLowerCase();

    changeSelectedSidebarItem(true, "poi", poi);

    if (currentPoiCategory === "default") {
      poiType = "points of interest";

      const initial = $("#content-title").text() !== "Points of Interest";

      addPoisToSidebar(initial);
    }

    if (currentPoiCategory !== "default") {
      addPoisToSidebar(false);
    }

    let title = `Exit selected ${poiType}`;

    if (exitEnabled) {
      $("#exit-button").attr("title", title);
      $("#exit-button").attr("aria-label", title);
    } else {
      changeExitButton(false, title);
    }
  });

  ["mouseenter", "touchstart"].forEach((eventType) => {
    map.on(
      eventType,
      [
        "hovered-country-fill",
        "chosen-pois",
        "default-pois",
        "modern-markers-layer",
      ],
      () => {
        map.getCanvas().style.cursor = "pointer";
      },
    );
  });

  ["mouseleave", "touchend"].forEach((eventType) => {
    map.on(
      eventType,
      [
        "hovered-country-fill",
        "chosen-pois",
        "default-pois",
        "modern-markers-layer",
      ],
      () => {
        map.getCanvas().style.cursor = "";
      },
    );
  });

  ["mousemove", "touchmove"].forEach((eventType) => {
    map.on(eventType, ["hovered-country-fill"], (e) => {
      if (e.features.length > 0) {
        if (hoveredCountryId !== null) {
          map.setFeatureState(
            {
              source: "country-borders",
              sourceLayer: "country_bordersgeo",
              id: hoveredCountryId,
            },
            { hover: false },
          );
        }

        hoveredCountryId = e.features[0].properties.iso_a2;

        map.setFeatureState(
          {
            source: "country-borders",
            sourceLayer: "country_bordersgeo",
            id: hoveredCountryId,
          },
          { hover: true },
        );
      }
    });
  });

  ["mouseleave", "touchend"].forEach((eventType) => {
    map.on(eventType, ["hovered-country-fill"], (e) => {
      if (hoveredCountryId !== null) {
        map.setFeatureState(
          {
            source: "country-borders",
            sourceLayer: "country_bordersgeo",
            id: hoveredCountryId,
          },
          { hover: false },
        );
      }

      hoveredCountryId = null;
    });
  });

  $(document).on("pointermove", "#history-marker", function (e) {
    e.stopPropagation();

    if (disableAllButtons) {
      $(this).attr("aria-expanded", "false");
      $(this).closest(".mapboxgl-marker").css("z-index", "");
      return;
    }

    $(this).attr("aria-expanded", "true");
    $(this).closest(".mapboxgl-marker").css("z-index", 1000);

    if (hoveredCountryId !== null) {
      map.setFeatureState(
        {
          source: "country-borders",
          sourceLayer: "country_bordersgeo",
          id: hoveredCountryId,
        },
        { hover: false },
      );
      hoveredCountryId = null;
    }
  });

  $(document).on("pointerleave", "#history-marker", function () {
    $(this).attr("aria-expanded", "false");
    $(this).closest(".mapboxgl-marker").css("z-index", "");
  });

  $("#zoom-in").on("click", () => {
    if (disableAllButtons) return;

    if (chosenCountryISO) {
      updateChosenCountryState();
    }

    let currentZoom = map.getZoom();
    map.easeTo({ zoom: currentZoom + 0.3 });
  });

  $("#zoom-out").on("click", () => {
    if (disableAllButtons) return;

    if (chosenCountryISO) {
      updateChosenCountryState();
    }

    let currentZoom = map.getZoom();

    map.easeTo({ zoom: currentZoom - 0.3 });
  });

  $("#history-control").on("click", async () => {
    if (disableAllButtons) return;

    clearTimeout(wikipediaTimer);

    disableAllButtons = true;

    if (chosenCountryISO) {
      updateChosenCountryState();
    }

    changePanelSpinners(true);

    if (historyMode) {
      try {
        await getToken();
      } catch (err) {
        console.log(err);
        disableAllButtons = false;
        changePanelSpinners(false);
        return;
      }
    }

    await changeHistoryMode(map, !historyMode);
  });

  $("#style-control").on("click", async () => {
    if (disableAllButtons) return;

    clearTimeout(wikipediaTimer);

    disableAllButtons = true;
    changePanelSpinners(true);
    disableMapInteraction(true);

    try {
      await getToken();
    } catch {
      // make notification message
      disableAllButtons = false;
      changePanelSpinners(false);
      disableMapInteraction(false);
      return;
    }

    if (historyMode) {
      await changeHistoryMode(map, false);
      return;
    }

    const zoom = map.getZoom();

    const currentIndex = styles.findIndex(
      (style) => currentBaseLayer === style.name,
    );

    const nextIndex = currentIndex === 0 ? 1 : 0;

    try {
      currentBaseLayer = styles[nextIndex].name;

      localStorage.setItem(
        "currentBaseLayer",
        JSON.stringify(currentBaseLayer),
      );

      const styleLoaded = await setMapStyleAndWait(styles[nextIndex].url, {
        diff: false,
      });

      if (!styleLoaded) {
        throw new Error("Map style failed to load");
      }

      const currentPoiLayer =
        currentPoiCategory === "default" ? "default-pois" : "chosen-pois";

      if (chosenCountryISO) {
        setTimeout(() => {
          setFeatureStateSafe(
            {
              source: "country-borders",
              sourceLayer: "country_bordersgeo",
              id: chosenCountryISO,
            },
            { chosen: true },
          );
        }, 500);
      }

      if (zoom >= 9 && currentPois) {
        addPoiSourceAndLayer(currentPois, currentPoiLayer);
      }
    } catch (err) {
      console.error(err);
    } finally {
      disableAllButtons = false;
      disableMapInteraction(false);
      changePanelSpinners(false);
    }
  });

  $("#exit-button").on("click", async () => {
    if (disableAllButtons) return;

    if (chosenCountryISO) {
      clearSidebarContent();
      changeSelectedSidebarItem(false);
      selectedSearch = null;
      selectedPoi = null;
      currentMarker = null;
      currentPoiCategory = "default";

      addMarkersSourceAndLayer([]);
      await updateChosenCountryState();

      await flyToPromise({
        speed: 0.5,
        zoom: map.getZoom() - 0.5,
        duration: 1000,
      });

      return;
    }

    if (historyMode) {
      if (eventPopup) {
        disableAllButtons = true;
        changePanelSpinners(true);

        eventPopup.remove();
        eventPopup = null;

        await flyToPromise({
          speed: 0.5,
          zoom: map.getZoom() - 0.5,
          duration: 1500,
        });

        disableAllButtons = false;
        changePanelSpinners(false);

        return;
      }
      if (selectedHistoricalEvent) {
        disableAllButtons = true;
        disableMapInteraction(true);
        changePanelSpinners(true);

        let zoom = 2;

        if (map.getZoom() <= 2) zoom = map.getZoom() - 0.5;

        await flyToPromise({
          speed: 0.5,
          zoom,
          duration: 1500,
        });

        try {
          map.filterByDate("2013-01-01");

          if (eventPopup) {
            eventPopup.remove();
            eventPopup = null;
          }

          await animateFog(map.getFog(), historyFog, 1500);

          const isDaySliderEnabled =
            $("#day-slider-container-lg").attr("aria-disabled") === "false" ||
            $("#day-slider-container-sm").attr("aria-disabled") === "false";

          $("#history-year").attr("aria-disabled", "true");
          $("#history-year").addClass("animate-end_absolute");


          disableAllButtons = false;
          disableMapInteraction(false);
          selectedHistoricalEvent = null;
          clearSidebarContent();

          await createMarkersFromHistoricalEvents(historicalEvents);

          addHistoricalEventsToSidebar(historicalEvents);

          $("#content-subtitle-container").removeClass("invisible");

          $("#content-subtitle").text(`${historicalEvents.length} results`);

          expandSidebar(true);

          changeExitButton(false, `Exit events from ${currentDate}`);
        } catch (err) {
          addErrorToMap("Problem loading map date - try again");
          console.log(err);
        } finally {
          changePanelSpinners(false);
          disableAllButtons = false;
          disableMapInteraction(false);
        }

        return;
      }

      if (historicalEvents.length) {
        disableAllButtons = true;
        disableMapInteraction(true);
        changePanelSpinners(true);

        try {
          let zoom = 2;

          if (map.getZoom() <= 2) zoom = map.getZoom() - 0.5;

          await flyToPromise({
            speed: 0.5,
            zoom,
            duration: 1500,
          });

          await returnToDefaultHistoryMap();

          changeExitButton(true);
        } catch {
          if (historicalEvents.length) {
            addHistoricalEventsToSidebar(historicalEvents);

            await createMarkersFromHistoricalEvents(historicalEvents);

            addHistoricalEventsToSidebar(historicalEvents);

            $("#content-subtitle-container").removeClass("invisible");

            $("#content-subtitle").text(`${historicalEvents.length} results`);

            expandSidebar(true);

            changeExitButton(false, `Exit events from ${currentDate}`);
          }
        } finally {
          changePanelSpinners(false);
          disableAllButtons = false;
          disableMapInteraction(false);
        }

        return;
      }
    } else {
      if (currentMarker) {
        currentMarker = null;
        addMarkersSourceAndLayer([]);
        changeSelectedSidebarItem(false);
        selectedPoi = null;
        selectedSearch = null;

        if (
          currentPoiCategory === "default" &&
          $("#content-results").find("#search-content-item").length !== 0
        ) {
          clearSidebarContent();
          pausingPoiSearch(false);

          if (searchResults.length) {
            appendSearchResults(searchResults);
          }

          changeExitButton(true);
        }

        await flyToPromise({
          speed: 0.5,
          zoom: map.getZoom() - 0.5,
          duration: 1000,
        });

        return;
      }

      if (
        currentPoiCategory === "default" &&
        $("#content-results").find("#poi-content-item").length !== 0
      ) {
        clearSidebarContent();
        pausingPoiSearch(false);

        if (searchResults.length) {
          appendSearchResults(searchResults);
        }

        changeExitButton(true);

        await flyToPromise({
          speed: 0.5,
          zoom: map.getZoom() - 0.5,
          duration: 1000,
        });

        return;
      }

      if (currentPoiCategory !== "default") {
        currentPoiCategory = "default";
        changeExitButton(true);

        map.flyTo({
          speed: 0.5,
          zoom: map.getZoom() - 0.5,
          duration: 1000,
        });

        clearSidebarContent();

        addPoiSourceAndLayer([], "default-pois");

        if (searchResults.length) {
          appendSearchResults(searchResults);
        }

        return;
      }
    }
  });

  $("#country-select-button").on("click", async ({ target }) => {
    if (disableAllButtons) return;

    const selectListStatus =
      $("#country-select-list").attr("aria-disabled") === "false"
        ? "true"
        : "false";

    $("#country-select-list").attr("aria-disabled", selectListStatus);
  });

  $("#country-select-list").on(
    "click",
    "#country-list-option",
    async ({ target }) => {
      if (disableAllButtons) return;

      disableAllButtons = true;
      changePanelSpinners(true);
      disableMapInteraction(true);
      expandSidebar(false);

      if (chosenCountryISO) {
        updateChosenCountryState();
      }

      $("#country-select-list").attr("aria-disabled", "true");

      let historyInfo;

      if (historyMode) {
        clearTimeout(wikipediaTimer);
        await returnToDefaultHistoryMap();

        try {
          historyInfo = await getHistoryOfCountry(target.textContent);
        } catch (err) {
          console.log(err);
        }
      }

      try {
        updateChosenCountryState(target.getAttribute("value"));

        const countryInfo = await getCountryDataAndFitBounds(
          target.getAttribute("value"),
        );

        if (historyMode) {
          await createHistoryCountryPopup(historyInfo);
        } else {
          await createModernCountryPopup(countryInfo);
        }
      } catch (err) {
        console.log(err);
        updateChosenCountryState();
        disableMapInteraction(false);
      } finally {
        disableAllButtons = false;
        changePanelSpinners(false);
      }
    },
  );

  $("#country-select").on("change", async function ({ target }) {
    if (disableAllButtons || historyMode) return;

    disableAllButtons = true;
    changePanelSpinners(true);
    disableMapInteraction(true);
    expandSidebar(false);

    if (chosenCountryISO) {
      updateChosenCountryState();
    }

    try {
      updateChosenCountryState(target.value);

      const countryInfo = await getCountryDataAndFitBounds(target.value);

      await createModernCountryPopup(countryInfo);
    } catch (err) {
      console.log(err);
      updateChosenCountryState();
      disableMapInteraction(false);
    } finally {
      disableAllButtons = false;
      changePanelSpinners(false);
    }
  });
});

$("#error-map").on("pointerenter", () => {
  if ($("#error-map").attr("aria-disabled") === "true") return;

  clearTimeout(errorMapTimer);
});

$("#error-map").on("pointerleave", () => {
  if ($("#error-map").attr("aria-disabled") === "true") return;

  errorMapTimer = removeErrorFromMap();
});

$("#continue-search-map").on("click", async () => {
  if (disableAllButtons || historyMode) return;

  const zoom = map.getZoom();

  if (pausePoiSearch) {
    pausingPoiSearch(false);

    await flyToPromise({
      speed: 0.5,
      zoom: zoom - 0.5,
      duration: 1000,
    });
  } else {
    pausingPoiSearch(true);

    await flyToPromise({
      speed: 0.5,
      zoom: zoom + 0.5,
      duration: 1000,
    });
  }
});

$("#continue-search-map-sm").on("click", async () => {
  if (disableAllButtons || historyMode) return;

  const zoom = map.getZoom();

  if (pausePoiSearch) {
    pausingPoiSearch(false);

    await flyToPromise({
      speed: 0.5,
      zoom: zoom - 0.5,
      duration: 1000,
    });
  } else {
    pausingPoiSearch(true);

    await flyToPromise({
      speed: 0.5,
      zoom: zoom + 0.5,
      duration: 1000,
    });
  }
});

async function getOverpassPois(bounds, category) {
  const response = await $.ajax({
    url: `/api/overpass_pois?category=${encodeURIComponent(category)}`,
    method: "POST",
    contentType: "application/json",
    dataType: "json",
    data: JSON.stringify(bounds),
  });

  if (!response || !Array.isArray(response.data)) {
    throw new Error("Invalid POI response from API");
  }

  return response.data;
}

let previousFog;

async function changeHistoryMode(map, enabled) {
  clearTimeout(timeout);
  clearTimeout(moveTimer);

  const zoom = map.getZoom();
  const { lng, lat } = map.getCenter();
  const centeredIncorrect = lng !== -15.81099973 && lat !== 41.8295758;

  let styleJson;

  if (enabled) {
    expandSidebar(false);
    disableMapInteraction(true);
    $("#content-chosen").empty();
    $("#content-chosen").attr("aria-disabled", "true");
    changePanelSpinners(false);
    removeAllButtons(true);
    previousFog = map.getFog();
    const previousHistoryMode = historyMode;

    if (zoom !== 2.5 && centeredIncorrect) {
      await flyToPromise({
        center: [-15.81099973, 41.8295758],
        speed: 0.5,
        zoom: 2.5,
        duration: 1000,
      });
    }

    try {
      styleJson = await fetchStyleBeforeApply(styles[2].url);

      map.flyTo({
        center: [-15.81099973, 41.8295758],
        speed: 0.5,
        zoom: 1.5,
        duration: 2000,
      });

      await animateFog(previousFog, historyFog, 1500);

      historyMode = true;
      const styleLoaded = await setMapStyleAndWait(styleJson, { diff: false });

      if (!styleLoaded) {
        throw new Error("History style failed to load");
      }

      localStorage.setItem("historyMode", JSON.stringify(true));

      $("#category-panel > *").attr("aria-checked", "false");

      setLayerVisibility("chosen-pois", "none");
      setLayerVisibility("default-pois", "none");
      setLayerVisibility("modern-markers-layer", "none");

      if (map.getSource("markers-source")) {
        map.getSource("markers-source").setData({
          type: "FeatureCollection",
          features: [],
        });
      }

      map.loadImage(
        "https://docs.mapbox.com/mapbox-gl-js/assets/custom_marker.png",
        (error, image) => {
          if (error) {
            console.error("Unable to load custom marker image:", error);
            return;
          }

          if (!map.hasImage("custom-marker")) {
            map.addImage("custom-marker", image);
          }
        },
      );

      clearSidebarContent();
      changeSelectedSidebarItem(false);

      pausingPoiSearch(true);

      map.filterByDate("2013-01-01");
      await applyCountryLayers();
      applyHistoryStyles();
      updateChosenCountryState();

      setTimeout(() => {
        applyHistoryHtml(true);
        disableMapInteraction(false);
      }, 2000);
    } catch (err) {
      console.error(err);
      historyMode = previousHistoryMode;
      disableMapInteraction(false);
    } finally {
      disableAllButtons = false;
      updateChosenCountryState();
      removeAllButtons(false);
      currentPois = [];
      currentMarker = null;
      selectedPoi = null;
      selectedSearch = null;
    }
  } else {
    expandSidebar(false);
    $("#content-chosen").empty();
    $("#content-chosen").attr("aria-disabled", "true");
    disableMapInteraction(true);
    changePanelSpinners(false);
    removeAllButtons(true);
    const previousHistoryMode = historyMode;

    if (zoom !== 1.5 || centeredIncorrect) {
      await flyToPromise({
        center: [-15.81099973, 41.8295758],
        speed: 0.5,
        zoom: 1.5,
        duration: 2000,
      });
    }

    await returnToDefaultHistoryMap();

    let { url } = styles.find(({ name }) => name === currentBaseLayer);

    try {
      historyMode = false;

      try {
        await getToken();
      } catch (err) {
        console.error(
          "Unable to refresh Mapbox token before restoring style:",
          err,
        );
      }

      let styleLoaded = await setMapStyleAndWait(url, { diff: false });

      if (!styleLoaded) {
        try {
          await getToken();
        } catch (err) {
          console.error(
            "Unable to refresh Mapbox token for style retry:",
            err,
          );
        }

        styleLoaded = await setMapStyleAndWait(url, { diff: false });
      }

      if (!styleLoaded) {
        throw new Error("Base style failed to load");
      }

      localStorage.setItem("historyMode", JSON.stringify(false));

      setTimeout(() => {
        applyHistoryHtml(false);
        disableMapInteraction(false);
      }, 1500);

      setLayerVisibility("modern-markers-layer", "visible");

      if (map.getSource("markers-source")) {
        map.getSource("markers-source").setData({
          type: "FeatureCollection",
          features: [],
        });
      }

      clearSidebarContent();
      changeSelectedSidebarItem(false);

      setLayerVisibility("default-pois", "visible");
      currentPoiCategory = "default";
      pausingPoiSearch(false);
      updateChosenCountryState();
    } catch (err) {
      console.error(err);
      historyMode = previousHistoryMode;
      disableMapInteraction(false);
    } finally {
      removeAllButtons(false);
      disableAllButtons = false;
      updateChosenCountryState();
    }
  }
}

async function fetchStyleBeforeApply(url) {
  return await $.ajax({
    url: url,
    method: "GET",
    dataType: "json",
  });
}
