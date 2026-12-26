<?php
    header('Content-Type: application/json');
    session_start();

    require_once dirname(__DIR__) . '/functions.php';
    require_once dirname(__DIR__) . '/error_handle.php';
    require_once dirname(__DIR__) . '/model/map_db.php';

    $parsedUrl = parse_url($_SERVER['REQUEST_URI']);

    if (!$parsedUrl) {
        http_response_code(401);
        echo json_encode(['data' => ['error' => 'Malformed url', 'details' => 'Please correct URL format']]);
        exit;
    }

    [$path, $queriesFormatted] = parsePathAndQueryString($parsedUrl);

    if (($path[2] ?? null) === 'search') {
        enforceRateLimit('mapbox_search', 120, 60);
        checkRequestCount('search');

        $endpoint = $queriesFormatted['endpoint'] ?? null;

        if ($endpoint === 'forward') {
            $rawQuery = $queriesFormatted['q'] ?? '';
            $query = trim(strip_tags(rawurldecode($rawQuery)));

            if ($query === '' || strlen($query) > 256) {
                http_response_code(400);
                echo json_encode(['error' => 'Invalid query', 'details' => 'Search query is missing or too long']);
                exit;
            }

            $limit = isset($queriesFormatted['limit']) ? (int)$queriesFormatted['limit'] : 10;
            if ($limit < 1 || $limit > 10) {
                http_response_code(400);
                echo json_encode(['error' => 'Invalid limit', 'details' => 'Limit must be between 1 and 10']);
                exit;
            }

            $params = [
                'q' => $query,
                'limit' => $limit,
                'access_token' => $_ENV['MAPBOX_TOKEN_DEFAULT'],
            ];

            if (isset($queriesFormatted['proximity'])) {
                $proximity = rawurldecode($queriesFormatted['proximity']);
                $isIpProximity = strtolower($proximity) === 'ip';
                if (!$isIpProximity && !preg_match('/^-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?$/', $proximity)) {
                    http_response_code(400);
                    echo json_encode(['error' => 'Invalid proximity', 'details' => "Proximity must be 'ip' or longitude,latitude"]);
                    exit;
                }
                $params['proximity'] = $isIpProximity ? 'ip' : $proximity;
            }

            $url = 'https://api.mapbox.com/search/searchbox/v1/forward?' . http_build_query($params);

            $response = fetchApiCall($url, true);

            incrementRequestCount('search');

            $decodedResponse = decodeResponse($response);

            if (isset($decodedResponse['error'])) {
                http_response_code(500);
                echo json_encode($decodedResponse);
                exit;
            }

            http_response_code(200);
            echo json_encode(['data' => $decodedResponse['features'] ?? []]);
            exit;
        }

        if ($endpoint === 'reverse') {
            $latitude = $queriesFormatted['latitude'] ?? null;
            $longitude = $queriesFormatted['longitude'] ?? null;
            $limit = $queriesFormatted['limit'] ?? 10;

            if (!is_numeric($latitude) || !is_numeric($longitude) || !is_numeric($limit)) {
                http_response_code(400);
                echo json_encode(['error' => 'Invalid coordinates', 'details' => 'Latitude, longitude and limit must be numeric']);
                exit;
            }

            $latitude = (float)$latitude;
            $longitude = (float)$longitude;
            $limit = (int)$limit;

            if (
                !is_finite($latitude) || !is_finite($longitude) ||
                $latitude < -90 || $latitude > 90 ||
                $longitude < -180 || $longitude > 180 ||
                $limit < 1 || $limit > 10
            ) {
                http_response_code(400);
                echo json_encode(['error' => 'Invalid parameters', 'details' => 'Coordinates or limit are outside valid ranges']);
                exit;
            }

            $url = 'https://api.mapbox.com/search/searchbox/v1/reverse?' . http_build_query([
                'longitude' => $longitude,
                'latitude' => $latitude,
                'limit' => $limit,
                'access_token' => $_ENV['MAPBOX_TOKEN_DEFAULT'],
            ]);

            $response = fetchApiCall($url, true);

            incrementRequestCount('search');

            $decodedResponse = decodeResponse($response);

            if (isset($decodedResponse['error'])) {
                http_response_code(500);
                echo json_encode($decodedResponse);
                exit;
            }

            $results = [];

            if (count($decodedResponse['features'] ?? []) === 0) {
                http_response_code(200);
                echo json_encode(['data' => null]);
                exit;
            }

            foreach ($decodedResponse['features'] as $feature) {
                $context = $feature['properties']['context'] ?? [];

                foreach ($context as $key => $value) {
                    if (($key === 'region' || $key === 'place' || $key === 'district' || $key === 'neighborhood') && (!isset($results[$key]) || $results[$key] !== null)) {
                        $results[$key] = $value['name'] ?? null;
                    }
                }
            }

            http_response_code(200);
            echo json_encode(['data' => $results]);
            exit;
        }

        http_response_code(400);
        echo json_encode(['error' => 'Invalid endpoint', 'details' => 'Endpoint must be forward or reverse']);
        exit;
    }
