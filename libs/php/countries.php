<?php
    header('Content-Type: application/json');

    require_once './functions.php';
    require_once './error_handle.php';


    $parsedUrl = parse_url($_SERVER['REQUEST_URI']);

    [$path, $queriesFormatted] = parsePathAndQueryString($parsedUrl);

    if (($path[1] ?? null) === "countries") {
        enforceRateLimit('countries', 120, 60);

        $countryISO = $queriesFormatted["country"] ?? null;

        if (!is_string($countryISO) || $countryISO === '') {
            http_response_code(400);
            echo json_encode(['error' => 'Invalid country', 'details' => 'Country parameter is required']);
            exit;
        }
    
        if ($countryISO !== "all") {     
            if (!preg_match('/^[A-Za-z]{2}$/', $countryISO)) {
                http_response_code(400);
                echo json_encode(['error' => 'Invalid country code', 'details' => 'Country must be a two-letter ISO code']);
                exit;
            }

            $restISO = strtolower($countryISO);
            
            $geonamesUrl = "https://secure.geonames.org/countryInfo?" . http_build_query([
                'country' => $countryISO,
                'username' => $_ENV['GEO_USERNAME'],
            ]);
            $restCountriesUrl = "https://api.restcountries.com/countries/v5/codes.alpha_2/" . rawurlencode($restISO) . "?pretty=1";

            $geonamesResponse = fetchApiCall($geonamesUrl, false);
            $restCountriesResponse = fetchApiCall($restCountriesUrl, false, false, 
            ["Authorization: Bearer {$_ENV['REST_COUNTRY_KEY']}"]);


            $decodedGeonamesResponse = decodeResponse($geonamesResponse, 'xml');
            $decodedRestResponse = decodeResponse($restCountriesResponse);

            if (!isset($decodedGeonamesResponse['error'])) {
                $decodedGeonamesResponse['country']['apiName'] = 'geonames';
            }
            if (!isset($decodedRestResponse['error'])) {
                $decodedRestResponse['data']['objects'][0]['apiName'] = 'rest-countries';
            }

            http_response_code(200);
            echo json_encode(["data" => [$decodedRestResponse['data']['objects'][0], $decodedGeonamesResponse['country']]]);
            exit;
        }  
        
        $countriesArray = json_decode(file_get_contents("./country_borders.geo.json"), true)["features"];

        if ($countriesArray === null || json_last_error() !== JSON_ERROR_NONE) {
            http_response_code(500);
            echo json_encode(['error' => "Error retrieving countries from server", 'details' => 'Issue retrieving all countries']);
            exit;
        }
        
        http_response_code(200);
        echo json_encode(["data" => $countriesArray]);
        exit;
    }

    http_response_code(404);
    echo json_encode(['error' => 'Not found', 'details' => 'Invalid API endpoint']);
