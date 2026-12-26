<?php
    header('Content-Type: application/json');

    require_once "functions.php";
    require_once './error_handle.php';


    $parsedUrl = parse_url($_SERVER['REQUEST_URI']);

    [$path] = parsePathAndQueryString($parsedUrl, false);

    if (($path[1] ?? null) === "ipinfo") {
        enforceRateLimit('ipinfo', 60, 60);

        $token = $_ENV['IPINFO_TOKEN'] ?? getenv('IPINFO_TOKEN');
        $token = is_string($token) ? trim($token) : '';

        $decodedResponse = null;

        if ($token !== '') {
            $url = "https://ipinfo.io/json?token=" . rawurlencode($token);
            $response = fetchApiCall($url, false);
            $candidate = is_array($response) ? $response : decodeResponse($response);

            if (is_array($candidate) && !isset($candidate['error']) && isset($candidate['loc'])) {
                $decodedResponse = $candidate;
            }
        }

        if ($decodedResponse === null) {
            $fallbackResponse = fetchApiCall(
                'https://ipwho.is/',
                false,
                false,
                ['Accept: application/json', 'User-Agent: DoubleMap/1.0']
            );
            $candidate = is_array($fallbackResponse) ? $fallbackResponse : decodeResponse($fallbackResponse);

            if (
                is_array($candidate) &&
                !isset($candidate['error']) &&
                ($candidate['success'] ?? true) === true &&
                isset($candidate['latitude'], $candidate['longitude'])
            ) {
                $decodedResponse = [
                    'loc' => $candidate['latitude'] . ',' . $candidate['longitude'],
                    'country' => $candidate['country_code'] ?? null,
                    'region' => $candidate['region'] ?? null,
                    'city' => $candidate['city'] ?? null,
                ];
            }
        }

        if ($decodedResponse === null) {
            http_response_code(502);
            echo json_encode([
                'error' => 'Location service unavailable',
                'details' => 'Unable to determine location',
            ]);
            exit;
        }

        http_response_code(200);
        echo json_encode(["data" => $decodedResponse]);
        exit;
    }