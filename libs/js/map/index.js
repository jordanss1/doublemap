function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return character;
    }
  });
}

function safeUrl(value, fallback = '') {
  if (typeof value !== 'string') return fallback;

  const url = value.trim();

  if (/^(https?:\/\/|\/\/|\/|\.\/|libs\/|assets\/)/i.test(url)) {
    return url;
  }

  return fallback;
}

function escapeUrl(value, fallback = '') {
  return escapeHtml(safeUrl(value, fallback));
}

/// <reference path="../jquery.js" />

let currentBaseLayer =
  JSON.parse(localStorage.getItem("currentBaseLayer")) ?? "Standard";
let historyMode = JSON.parse(localStorage.getItem("historyMode"))
  ? true
  : false;

const styles = [
  { name: "Standard", url: "mapbox://styles/mapbox/standard" },
  { name: "Dark", url: "mapbox://styles/mapbox/navigation-night-v1" },
  {
    name: "History",
    url: "https://www.openhistoricalmap.org/map-styles/main/main.json",
  },
];

let categoryList = [];
let userGeo;
let mostRecentLocation = {
  latitude: null,
  longitude: null,
  context: {
    iso_a2: null,
    region: null,
    place: null,
    neighborhood: null,
    district: null,
    name: null,
  },
};
let searchResults = [];
let searchTerm;
let currentPois = [];
let historicalEvents = [];
let previousPois = [];
let currentPoiCategory = "default";
let countryList = [];
let hoveredCountryId = null;
let chosenCountryISO = null;
let pausePoiSearch = false;
let selectedPoi;
let selectedSearch;
let selectedHistoricalEvent;
let historyMarkerGroup = [];
let currentDate = null;
let currentMarker = null;
let disableAllButtons = false;
let countryPopup;
let eventPopup;
let errorMapTimer;
let wikipediaTimer;

let categoryPanelButtons = [
  "#hotel-button",
  "#bank-button",
  "#museum-button",
  "#shopping-button",
  "#food_and_drink-button",
  "#coffee-button",
  "#park-button",
];

let tokenCache = {
  token: null,
  expiresAt: null,
};

const tokenIsValid = () => {
  return tokenCache.token && Date.now() < tokenCache.expiresAt;
};

const getToken = async () => {
  if (tokenIsValid()) {
    return tokenCache.token;
  }

  const response = await $.ajax({
    url: "/api/mapboxgljs/token",
    method: "GET",
    dataType: "json",
  });

  mapboxgl.accessToken = response.data.token;
  tokenCache.token = response.data.token;
  tokenCache.expiresAt = Date.now() + 60 * 1000;

  return response.data.token;
};

const showBigError = (title, subtitle) => {
  $("#error-screen").attr("aria-disabled", "false");
  $("#big-error-title").text(title);
  $("#big-error-subtitle").text(subtitle);
};

const initialiseMap = () => {
  return new Promise(async (resolve, reject) => {
    try {
      await $.ajax({
        url: "/api/mapboxgljs/map",
        dataType: "json",
        method: "GET",
      });

      let url = styles[2].url;
      let token;

      try {
        token = await getToken();
      } catch (error) {
        throw error;
      }

      if (!historyMode) {
        url = styles.find((style) => currentBaseLayer === style.name).url;
      }

      map = new mapboxgl.Map({
        style: url,
        projection: "globe",
        container: "map",
        zoom: 1,
        padding: { left: 80, right: 0, top: 0, bottom: 0 },
        minZoom: 0.7,
        maxZoom: 17,
        center: [30, 15],
      });

      map.on("load", async () => {
        $("#search").val("");

        if ($("#preloader").length) {
          $("#preloader").fadeOut("slow", function () {
            $(this).remove();
          });
        }

        if (historyMode) {
          applyHistoryHtml(true);
          applyHistoryStyles();
          applyCountryLayers();
          map.filterByDate("2020-01-01");
          return resolve(map);
        }

        applyHistoryHtml(false);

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

        await applyCountryLayers();
        await retrieveAndApplyIcons(token);

        resolve(map);
      });
    } catch (error) {
      console.log(error);
      const details = error.responseJSON.details;

      showBigError("Can't load map", details);
      reject("Token could not be retrieved");
    }
  });
};

const popupOffsets = {
  top: [0, 0],
  "top-left": [0, 0],
  "top-right": [0, 0],
  bottom: [0, -30],
  "bottom-left": [0, -30],
  "bottom-right": [0, -30],
  left: [0, 0],
  right: [0, 0],
};

let animating = false;

const createModernCountryPopup = async (countryInfo) => {
  return new Promise((resolve) => {
    const { restCountries } = countryInfo;
    const {
      name,
      population,
      capital,
      area,
      flag,
      names,
      currencies,
      region,
      subregion,
    } = restCountries;

    countryPopup = new mapboxgl.Popup({
      offset: popupOffsets,
      anchor: "center",
      closeButton: false,
      closeOnClick: false,
      className: `country_popup  lg:!max-w-3xl md:!max-w-2xl sm:!max-w-lg xs:!max-w-[23rem] !max-w-sm !w-full`,
    });

    const translationsArray = Object.entries(names.translations)
      .map(([key, value]) => {
        if (key === "cym") {
          key = "eng";
        }

        key = key.toUpperCase();

        return {
          ...value,
          code: key,
        };
      })
      .sort((a, b) => (a.code === "ENG" ? -1 : b.code === "ENG" ? 1 : 0));

    const currency = Object.entries(currencies).map(([key, value]) => ({
      ...value,
      code: key,
    }))[0];

    countryPopup.setHTML(/*html*/ `
          <div class='flex flex-col gap-2'>
           <div class='grid grid-cols-[repeat(auto-fit,_minmax(250px,_1fr))] md:mt-3 mt-6 transition-all duration-300 gap-2 items-center'>
              <div id='country-image-button' title='Change country photo' aria-label='Change country photo' role='button'  aria-hidden='true' class='flex border-r-2  border-b-2 p-2 aspect-[2/1] h-full overflow-hidden w-full self-start relative rounded-bl-none rounded-br-md rounded-tr-none border-white-50 group/button'>
                  <img id='country-flag' alt="${escapeHtml(flag.description || "Country flag")}" src="${
                    escapeUrl(flag.url_svg ?? flag.url_png)
                  }" class=' w-full translate-x-4 object-contain delay-0 opacity-0 group-aria-hidden/button:opacity-100 relative group-aria-hidden/button:delay-1000 group-aria-hidden/button:translate-x-0 transition-all rounded-md ease-in-out' >
              </div>

              <div class='flex flex-col relative gap-4 h-fit'>
              
                <div id='country-name-button' role='button' title='Toggle name type' aria-label='Toggle name type'  aria-hidden='true' class='grid grid-cols-[max-content_auto] relative items-center p-2 gap-3 group/button'>
                  
                  <div class='group/toggle'>
                    <i id='name-toggle' class="fa-solid fa-toggle-off cursor-pointer group-aria-hidden/button:text-white-600 group-hover/toggle:opacity-100 group-hover/button:opacity-100 opacity-70 transition-all ease-in duration-100 text-sky-500 text-2xl"></i>
                  </div>
                  <div id='name-container' class='flex items-center md:justify-normal justify-center'>
                    <div  id='name-common' class="sm:text-3xl  xs:text-2xl text-xl text-center translate-x-4 delay-0 opacity-0 group-aria-hidden/button:opacity-100 relative font-title  group-aria-hidden/button:delay-1000 group-aria-hidden/button:translate-x-0 transition-all text-white-300  ease-in-out font-extrabold"
                    >
                      <span id='name-common-inner' aria-hidden='false' class='transition-all  ease-in-out duration-150 opacity-100 aria-hidden:opacity-0  [word-break:break-word]'>${
                        escapeHtml(names.common)
                      }</span>
                    </div>
                    <div  id='name-official' class="sm:text-3xl xs:text-2xl text-xl  py-1 max-h-[120px] overflow-y-auto opacity-100 text-center  translate-x-0 invisible absolute group-aria-hidden/button:opacity-0 group-aria-hidden/button:delay-0 font-title  delay-1000 group-aria-hidden/button:-translate-x-4 text-white-300 transition-all  ease-in-out font-extrabold"
                    >
                      <span id='name-official-inner' aria-hidden='false' class='transition-all  ease-in-out duration-150 opacity-100 aria-hidden:opacity-0  [word-break:break-word]'>${
                        escapeHtml(names.official)
                      }</span>
                    </div>
                  </div>
                </div>
              </div>
              <div class='absolute z-50 right-0 flex items-center justify-center gap-1 top-2 min-w-6'>
                <div role='button' title='Change name translation' aria-label='Change name translation' id='left-arrow' class='group flex items-center justify-end w-8'>
                  <i class="fa-solid fa-caret-left  text-xl scale-100 opacity-60 group-hover:opacity-100 group-hover:scale-110 group-active:scale-100 transition-all ease-in duration-100"></i>
                </div>
                <div class='min-w-11 text-center'>
                  <span aria-hidden='false' class='text-lg transition-all  ease-in-out duration-150 opacity-100 aria-hidden:opacity-0 font-title font-bold' id='translation-choice'>
                    ${escapeHtml(translationsArray[0].code)}
                  </span>
                </div>
                <div role='button' title='Change name translation' aria-label='Change name translation' id='right-arrow' class='group flex items-center justify-start w-8'>
                  <i class="fa-solid fa-caret-right text-xl scale-100 opacity-60 group-hover:opacity-100 group-hover:scale-110 group-active:scale-100 transition-all ease-in duration-100"></i>
                </div>
              </div>
            </div>
            <div class='my-2'>
              <table class='border-0 w-full overflow-x-auto table-fixed'>
                <thead>
                  <tr class='*:font-title *:font-bold *:text-sm xs:*:text-lg sm:*:text-xl'>
                    <th class='odd:bg-purple-800/60 even:bg-black/60 rounded-l-md'>Region</th>
                    <th class='odd:bg-purple-800/60 even:bg-black/60'>Subregion</th>
                    <th class='odd:bg-purple-800/60 even:bg-black/60 rounded-r-md'>Capital</th>
                  </tr>
                </thead>
                <tbody>
                  <tr class='*:font-sans *:font-medium text-xs xs:*:text-sm sm:*:text-lg *:text-center'>
                    <td>${escapeHtml(region)}</td>
                    <td>${escapeHtml(subregion)}</td>
                    <td>${escapeHtml(capital)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div class='grid grid-cols-[repeat(auto-fill,_minmax(250px,_1fr))] gap-4 p-2'>
              <div class='flex items-baseline gap-2'>
                <div class='rounded-md flex items-center justify-center w-7 h-7  border border-white-300 bg-gradient-to-r from-blue-300 via-purple-500 gap-2 to-pink-500'>
                  <i class="fa-solid fa-users-between-lines text-white-50 text-lg"></i>
                </div>
                <span class='sm:text-xl text-lg font-title'>${escapeHtml(population.toLocaleString())} <span class='text-lg font-title'>people</span></span>
              </div>
              <div class='flex items-baseline gap-2'>
                <div class='flex items-center justify-center w-7 h-7 rounded-md border border-white-300 bg-gradient-to-r from-blue-300 via-purple-500 gap-2 to-pink-500'>
                  <i class="fa-solid fa-coins text-white-50 text-lg"></i>                
                </div>
                <div class='*:mr-1'>
                  <span class='sm:text-xl text-lg font-title'>${
                    escapeHtml(currency.symbol)
                  }</span> 
                  <span class='sm:text-xl text-lg font-extralight relative bottom-0.5'>|</span>
                  <span class='sm:text-xl text-lg font-title'>${
                    escapeHtml(currency.code)
                  }</span> 
                  <span class='sm:text-xl text-lg font-extralight relative bottom-0.5'>|</span>
                  <span class='sm:text-xl text-lg font-title'>${
                    escapeHtml(currency.name)
                  }</span>
                </div> 
              </div>
              <div class='flex items-baseline gap-2'>
                <div class='flex items-center justify-center w-7 h-7 rounded-md border border-white-300 bg-gradient-to-r from-blue-300 via-purple-500 gap-2 to-pink-500'>
                  <i class="fa-solid fa-expand text-white-50 text-lg"></i>
                </div>
                <span class='sm:text-xl text-lg font-title'>${escapeHtml(area.kilometers)} </span>
                <span class='text-lg font-title'>kilometers</span>
              </div>
            </div>
          </div>
`);

    map.once("moveend", () => {
      const { lng, lat } = map.getCenter();

      countryPopup.setLngLat([lng, lat]).addTo(map);

      disableMapInteraction(false);

      resolve();

      setTimeout(() => {
        const nameCommon = $("#name-common")[0];
        const nameOfficial = $("#name-official")[0];

        if (nameCommon && nameOfficial) {
          const maxHeight = Math.max(
            nameCommon.scrollHeight,
            nameOfficial.scrollHeight,
          );

          $("#name-container").css("height", `${maxHeight}px`);
        }
      }, 100);

      $("#right-arrow").on("click", (e) => {
        e.stopPropagation();

        if (animating) return;

        animating = true;

        $("#name-common-inner").attr("aria-hidden", "true");
        $("#name-official-inner").attr("aria-hidden", "true");
        $("#translation-choice").attr("aria-hidden", "true");

        setTimeout(() => {
          const currentIndex = translationsArray.findIndex((translation) => {
            return translation.code === $("#translation-choice").text().trim();
          });

          const nextTranslation =
            translationsArray[
              currentIndex === translationsArray.length - 1
                ? 0
                : currentIndex + 1
            ];

          $("#translation-choice").text(nextTranslation.code);
          $("#name-common-inner").text(nextTranslation.common);
          $("#name-official-inner").text(nextTranslation.official);

          $("#name-common-inner").attr("aria-hidden", "false");
          $("#name-official-inner").attr("aria-hidden", "false");
          $("#translation-choice").attr("aria-hidden", "false");

          animating = false;
        }, 150);
      });

      $("#left-arrow").on("click", (e) => {
        e.stopPropagation();

        if (animating) return;

        animating = true;

        $("#name-common-inner").attr("aria-hidden", "true");
        $("#name-official-inner").attr("aria-hidden", "true");
        $("#translation-choice").attr("aria-hidden", "true");

        setTimeout(() => {
          const currentIndex = translationsArray.findIndex((translation) => {
            return translation.code === $("#translation-choice").text().trim();
          });

          const nextTranslation =
            translationsArray[
              currentIndex === 0
                ? translationsArray.length - 1
                : currentIndex - 1
            ];

          $("#translation-choice").text(nextTranslation.code);
          $("#name-common-inner").text(nextTranslation.common);
          $("#name-official-inner").text(nextTranslation.official);

          $("#name-common-inner").attr("aria-hidden", "false");
          $("#name-official-inner").attr("aria-hidden", "false");
          $("#translation-choice").attr("aria-hidden", "false");

          animating = false;
        }, 150);
      });

      $("#country-image-button").on("click", function () {
        if (animating) return;

        animating = true;

        const buttonEnabled =
          $("#country-image-button").attr("aria-hidden") === "false";

        if (buttonEnabled) {
          $("#country-image-button").attr("aria-hidden", "true");
          $("#country-coat").removeClass("animate-start_absolute");
          $("#country-coat").addClass("animate-end_absolute");
          $("#country-flag").removeClass("invisible");

          setTimeout(() => {
            $("#country-flag").removeClass("animate-end_absolute");
            $("#country-flag").addClass("animate-start_absolute");
            $("#country-coat").addClass("invisible");
            animating = false;
          }, 500);
        } else {
          $("#country-image-button").attr("aria-hidden", "false");
          $("#country-flag").removeClass("animate-start_absolute");
          $("#country-flag").addClass("animate-end_absolute");
          $("#country-coat").removeClass("invisible");

          setTimeout(() => {
            $("#country-coat").removeClass("animate-end_absolute");
            $("#country-coat").addClass("animate-start_absolute");
            $("#country-flag").addClass("invisible");

            animating = false;
          }, 500);
        }
      });

      $("#country-name-button").on("click", function () {
        if (animating) return;

        animating = true;

        const buttonEnabled =
          $("#country-name-button").attr("aria-hidden") === "false";

        if (buttonEnabled) {
          $("#country-name-button").attr("aria-hidden", "true");
          $("#name-official").removeClass("animate-start_absolute");
          $("#name-official").addClass("animate-end_absolute");
          $("#name-toggle").removeClass("fa-toggle-on");
          $("#name-toggle").addClass("fa-toggle-off");
          $("#name-common").removeClass("invisible");

          setTimeout(() => {
            $("#name-common").removeClass("animate-end_absolute");
            $("#name-common").addClass("animate-start_absolute");
            $("#name-official").addClass("invisible");
            animating = false;
          }, 500);
        } else {
          $("#country-name-button").attr("aria-hidden", "false");
          $("#name-common").removeClass("animate-start_absolute");
          $("#name-common").addClass("animate-end_absolute");
          $("#name-toggle").removeClass("fa-toggle-off");
          $("#name-toggle").addClass("fa-toggle-on");
          $("#name-official").removeClass("invisible");

          setTimeout(() => {
            $("#name-official").removeClass("animate-end_absolute");
            $("#name-official").addClass("animate-start_absolute");
            $("#name-common").addClass("invisible");
            animating = false;
          }, 500);
        }
      });
    });
  });
};

async function createHistoryCountryPopup(historyInfo) {
  return new Promise((resolve) => {
    const segmenter = new Intl.Segmenter("en", {
      granularity: "sentence",
    });

    const extract = String(historyInfo.extract ?? "");
    const sentences = Array.from(segmenter.segment(extract), (s) => s.segment);

    const groupedParagraphs = sentences
      .reduce((acc, sentence, index) => {
        if (index % 5 === 0) acc.push([]);
        acc[acc.length - 1].push(sentence);
        return acc;
      }, [])
      .map((group) => group.join(" "));

    countryPopup = new mapboxgl.Popup({
      offset: popupOffsets,
      anchor: "center",
      closeButton: false,
      closeOnClick: false,
      className: `country_popup history_country_popup !w-[min(94vw,58rem)] !max-w-[min(94vw,58rem)]`,
    });

    const image = historyInfo.image ?? "libs/css/assets/history-fallback.jpg";
    const safeImage = escapeUrl(image, "libs/css/assets/history-fallback.jpg");
    const safeTitle = escapeHtml(historyInfo.title || "Country history");

    const paragraphsHtml = groupedParagraphs.length
      ? groupedParagraphs
          .map((para, index) => {
            return /*html*/ `<p class="m-0 font-abel ${
              index === 0
                ? "text-[1.16rem] text-[#f4f7ff] first-letter:float-left first-letter:pr-2 first-letter:font-title first-letter:text-[3.2rem] first-letter:font-bold first-letter:leading-[0.78] first-letter:text-[#8ab8ff]"
                : "text-[1.06rem] text-[#cfdaef]"
            } leading-[1.68] tracking-[0.01em]">${escapeHtml(para)}</p>`;
          })
          .join("")
      : /*html*/ `<p class="m-0 rounded-2xl border border-dashed border-[rgba(158,197,255,0.25)] bg-white/[0.03] p-5 text-center font-abel text-[1.06rem] leading-[1.68] text-[#cfdaef]">No historical summary is available for this country yet.</p>`;

    countryPopup.setHTML(/*html*/ `
      <article class="flex max-h-[78vh] flex-col font-sans">
        <div class="relative min-h-[165px] max-h-[220px] shrink-0 overflow-hidden bg-[#111827] sm:min-h-[230px] sm:max-h-[310px]">
          <img class="block h-full min-h-[165px] max-h-[220px] w-full object-cover transition-transform duration-700 ease-out sm:min-h-[230px] sm:max-h-[310px]" src="${safeImage}" alt="${safeTitle} historical image" loading="lazy" />
          <div class="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(6,8,18,0.05)_0%,rgba(6,8,18,0.35)_42%,rgba(8,11,22,0.98)_100%),linear-gradient(90deg,rgba(8,11,22,0.55)_0%,transparent_55%)]"></div>
          <div class="absolute inset-x-0 bottom-0 z-[2] p-4 sm:px-7 sm:pb-5 sm:pt-6">
            <div class="inline-flex items-center gap-2 rounded-full border border-[rgba(158,197,255,0.28)] bg-[rgba(9,14,32,0.68)] px-2.5 py-1.5 font-title text-[0.64rem] font-semibold uppercase tracking-[0.16em] text-[#a9ccff] backdrop-blur-md">
              <i class="fa-solid fa-book-open text-blue-200"></i>
              <span>Wikipedia · Country history</span>
            </div>
            <h2 class="mt-3 font-title text-[clamp(1.55rem,3vw,2.35rem)] font-bold leading-[1.1] tracking-[-0.02em] text-white [text-shadow:0_3px_22px_rgba(0,0,0,0.65)]">${safeTitle}</h2>
          </div>
        </div>
        <div class="min-h-0 overflow-y-auto bg-[radial-gradient(circle_at_top_left,rgba(77,156,255,0.14),transparent_45%),linear-gradient(180deg,#0a1020_0%,#0b0716_100%)] p-4 sm:px-7 sm:py-5">
          <div class="flex flex-col gap-4">${paragraphsHtml}</div>
          <div class="mt-5 flex flex-col items-start gap-1 border-t border-white/10 pt-4 font-title text-[0.62rem] font-semibold uppercase tracking-[0.14em] text-[#7f8ba6] sm:flex-row sm:items-center sm:justify-between">
            <span><i class="fa-solid fa-timeline mr-1.5 text-[#8ab8ff]"></i>Historical overview</span>
            <span><i class="fa-solid fa-earth-americas mr-1.5 text-[#8ab8ff]"></i>Double Map</span>
          </div>
        </div>
      </article>
    `);

    map.once("moveend", () => {
      const { lng, lat } = map.getCenter();

      countryPopup.setLngLat([lng, lat]).addTo(map);

      disableMapInteraction(false);

      resolve();
    });
  });
}

const mapPromise = initialiseMap();

mapPromise.then((map) => {
  map.scrollZoom.setWheelZoomRate(0.005);
  map.scrollZoom.setZoomRate(0.005);
});
