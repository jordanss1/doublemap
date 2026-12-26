<?php


    function getClientIp () {
        $forwarded = $_SERVER['HTTP_X_FORWARDED_FOR'] ?? null;

        if (is_string($forwarded) && trim($forwarded) !== '') {
            $parts = array_values(array_filter(array_map('trim', explode(',', $forwarded))));
            if (count($parts)) {
                return $parts[count($parts) - 1];
            }
        }

        return $_SERVER['REMOTE_ADDR'] ?? 'unknown';
    }

    function enforceRateLimit (string $name, int $maxRequests, int $windowSeconds) {
        $ip = preg_replace('/[^a-zA-Z0-9:._-]/', '_', getClientIp());
        $key = preg_replace('/[^a-zA-Z0-9._-]/', '_', $name) . '_' . $ip;
        $file = sys_get_temp_dir() . '/doublemap_rate_' . sha1($key) . '.json';

        $fp = @fopen($file, 'c+');
        if (!$fp) {
            return;
        }

        if (!flock($fp, LOCK_EX)) {
            fclose($fp);
            return;
        }

        $contents = stream_get_contents($fp);
        $timestamps = json_decode($contents ?: '[]', true);
        if (!is_array($timestamps)) {
            $timestamps = [];
        }

        $now = time();
        $timestamps = array_values(array_filter($timestamps, function ($timestamp) use ($now, $windowSeconds) {
            return is_int($timestamp) && $timestamp > ($now - $windowSeconds);
        }));

        if (count($timestamps) >= $maxRequests) {
            flock($fp, LOCK_UN);
            fclose($fp);
            http_response_code(429);
            header('Retry-After: ' . $windowSeconds);
            header('Content-Type: application/json');
            echo json_encode(['error' => 'Rate limit exceeded', 'details' => 'Too many requests, please try again later']);
            exit;
        }

        $timestamps[] = $now;
        ftruncate($fp, 0);
        rewind($fp);
        fwrite($fp, json_encode($timestamps));
        fflush($fp);
        flock($fp, LOCK_UN);
        fclose($fp);
    }

    function stmtErrorCheck ($stmt, $db, $endOnError = true) {
        if (!$stmt) {
            if (!$endOnError) return false;

            error_log('Error executing sql stmt:' . $db->errorInfo());

            http_response_code(500);
            echo json_encode(["error" => "Error executing sql", "details" => "Could not execute SQL statement"]);
            exit;
        }
    }

    function decodeResponse ($response, $dataType = 'json') {
        if ($dataType === "xml") {
            $xmlObject = simplexml_load_string($response);
            
            if (!$xmlObject)   return ["error" => "Problem decoding xml", "details" => "Problem retrieving this info"];

            return json_decode(json_encode($xmlObject), true);
        } else {
            $decodedResponse = json_decode($response, true);

            if (json_last_error() !== JSON_ERROR_NONE) {
                error_log('Error decoding JSON:' . json_last_error_msg());

                return ["error" => "Problem decoding JSON", "details" => "Problem retrieving this info"];
            }

            return $decodedResponse;
        } 
    }


    function fetchOverpassQuery($query) {
        $defaultEndpoints = [
            'https://overpass-api.de/api/interpreter',
            'https://overpass.kumi.systems/api/interpreter',
            'https://overpass.private.coffee/api/interpreter',
            'https://overpass.openstreetmap.fr/api/interpreter',
        ];

        $configuredEndpoints = $_ENV['OVERPASS_URL'] ?? $_ENV['OVERPASS_ENDPOINTS'] ?? '';
        $endpoints = array_values(array_filter(array_map('trim', explode(',', (string)$configuredEndpoints))));
        if (!count($endpoints)) {
            $endpoints = $defaultEndpoints;
        }

        $lastError = 'No Overpass API endpoint was reachable';

        foreach ($endpoints as $endpoint) {
            $url = $endpoint . (str_contains($endpoint, '?') ? '&' : '?') . http_build_query(['data' => $query]);
            $ch = curl_init();

            if (!$ch) {
                $lastError = 'Failed to initialise Overpass cURL';
                continue;
            }

            curl_setopt_array($ch, [
                CURLOPT_URL => $url,
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_HTTPGET => true,
                CURLOPT_HTTPHEADER => [
                    'Accept: application/json',
                    'User-Agent: DoubleMap/1.0',
                ],
                CURLOPT_CONNECTTIMEOUT => 5,
                CURLOPT_TIMEOUT => 25,
            ]);

            $response = curl_exec($ch);
            $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
            $curlError = curl_error($ch);
            curl_close($ch);

            if ($response === false) {
                $lastError = 'Overpass request failed';
                error_log("Overpass endpoint failed ($endpoint): $curlError");
                continue;
            }

            if ($httpCode !== 200) {
                $lastError = "Overpass API error (HTTP $httpCode)";
                error_log("Overpass endpoint returned HTTP $httpCode: $endpoint");
                continue;
            }

            $decoded = json_decode($response, true);

            if (!is_array($decoded) || json_last_error() !== JSON_ERROR_NONE) {
                $lastError = 'Failed to decode Overpass response';
                error_log("Overpass endpoint returned a non-JSON response: $endpoint");
                continue;
            }

            if (isset($decoded['remark'])) {
                $lastError = 'Overpass returned an error';
                error_log("Overpass error from $endpoint: " . $decoded['remark']);
                continue;
            }

            if (!isset($decoded['elements']) || !is_array($decoded['elements'])) {
                $lastError = 'Invalid Overpass response';
                continue;
            }

            return $decoded;
        }

        return ['error' => 'Overpass request failed', 'details' => $lastError];
    }

     function fetchApiCall ($url, $endOnError, $wikipedia = false, $headers = []) {
        $ch = null;

        try {
            $ch = curl_init();

            if (!$ch) throw new Exception("Error initializing curl session");

            curl_setopt($ch, CURLOPT_URL, $url);
            curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
            curl_setopt($ch, CURLOPT_TIMEOUT, 20);

            if ($wikipedia) {
                curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
                curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, 2);

                $headers[] = "User-Agent: MyApp/1.0 (myemail@example.com)";
                $headers[] = "Accept: application/json";
            }

            if (!empty($headers)) {
                curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
            }

            $response = curl_exec($ch);
            $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);

            
            if ($response === false) throw new Error("Problem retrieving data: " . curl_error($ch));
    
            if ($httpCode !== 200) {
                throw new Exception("API error (HTTP $httpCode): $response");
            }

            return $response;
        } catch (Throwable $e) {
            $parsedUrl = parse_url($url);
            $host = $parsedUrl['host'] ?? 'upstream';
            $errorResponse = ["error" => $e->getMessage(), "details" => "Error making request to {$host} API"];

            if ($endOnError) {
                http_response_code(500);
                echo json_encode($errorResponse);
                exit;
            }

            return $errorResponse;
        } finally {
            if ($ch !== null) curl_close($ch);
        }
    }

    function parsePathAndQueryString ($parsedUrl, $queries = true) {
        $path = explode("/", trim($parsedUrl["path"], "/"));
        $queriesFormatted = $queries ? [] : null;
    
        if (!isset($path) || empty($path)) {
            http_response_code(400);
            echo json_encode(["details" => "Invalid path added to url"]);
            exit;
        }
        
        if ($queries) {
         $queryStringArray = explode("&", $parsedUrl["query"]);

            if (count($queryStringArray) ) {
                foreach ($queryStringArray as $queryString) {
                    $newQueryString = explode("=", $queryString);
        
                    $emptyKeyOrValue = empty($newQueryString[0]) || empty($newQueryString[1]);
        
                    if ($emptyKeyOrValue || count($newQueryString) !== 2) {
                        http_response_code(400);
                        echo json_encode(["details" => "Query string param was empty or formatted incorrectly"]);
                        exit;
                    }
        
                    $queriesFormatted[trim($newQueryString[0])] = trim($newQueryString[1]);
                }
            }
        }

        return [$path, $queriesFormatted];
    }


    function calculateDistance($lat1, $lon1, $lat2, $lon2) {
        $earthRadius = 6371; 
    
        $lat1 = deg2rad($lat1);
        $lon1 = deg2rad($lon1);
        $lat2 = deg2rad($lat2);
        $lon2 = deg2rad($lon2);
        
        $dLat = $lat2 - $lat1;
        $dLon = $lon2 - $lon1;
    
        $a = sin($dLat / 2) * sin($dLat / 2) +
                cos($lat1) * cos($lat2) *
                sin($dLon / 2) * sin($dLon / 2);
    
        $c = 2 * atan2(sqrt($a), sqrt(1 - $a));
    
        return $earthRadius * $c; 
    }

    function normalizeNode ($node, $queryKey, $category)  {
        $name = $node['tags']['name'] ?? $node['tags']['official_name'] ?? $node['tags']['not:name'] ?? $node['tags']['old_name'] ??  $node['tags']['brand'] ?? null;

        if (!$name || !isset($node['tags'][$queryKey])) {
            return null;
        }

        $houseNumber = $node['tags']['addr:housenumber'] ?? '';
        $street = $node['tags']['addr:street'] ?? '';

        $address_parts = array_filter([
            trim("$houseNumber $street"),
            $node['tags']['addr:city'] ?? null,
            $node['tags']['addr:postcode'] ?? null,
        ]);
        
        $place_formatted = implode(', ', $address_parts);
        $place_formatted = $place_formatted ? trim($place_formatted) : null;

        $latitude_offset = 0.109793;
        $longitude_offset = 0.133655;
    
        $minLatitude = $node['lat'] - $latitude_offset;
        $maxLatitude = $node['lat'] + $latitude_offset;
        $minLongitude = $node['lon'] - $longitude_offset;
        $maxLongitude = $node['lon'] + $longitude_offset;
    
        $bbox = [$minLongitude, $minLatitude, $maxLongitude, $maxLatitude];

        return [
            'type' =>	"Feature",
            'geometry' => [ 'type' => "Point", 'coordinates' => [$node['lon'], $node['lat']] ],
            'properties' => [ 
                'name' => $name,
                'name_preferred' =>	$node['tags']['official_name'] ?? $node['tags']['name'] ?? $node['tags']['not:name'] ?? $node['tags']['old_name'] ??  $node['tags']['brand'] ?? null,
                'feature_type' => "place",
                'canonical_id' => $category,
                'place_formatted' =>	$place_formatted,
                'email' => $node['tags']['email'] ?? null,
                'rating' => $node['tags']['fhrs:rating'] ?? null,
                'opening_hours' => $node['tags']['opening_hours'] ?? null,
                'phone' => $node['tags']['phone'] ?? null,
                'website' => $node['tags']['website'] ?? null,
                'coordinates' => [ 'latitude' => $node['lat'], 'longitude' => $node['lon'] ],
                'bbox' => $bbox,
                'language'=> "need_request_lang",
                'maki'=> "marker",
                'id' => bin2hex(random_bytes(8))
                 ],
        ];

    };

    function findNearbyNodesAndNormalize ($nodes, $queryKey, $category, $maxCount) {
        $filteredNodes = [];

        $filteredNodes = array_map(function ($node) use ($queryKey, $category, ) {
            $normalizedNode = normalizeNode($node, $queryKey, $category);
            return $normalizedNode;
        }, $nodes);

        $filteredNodes = array_values(array_filter($filteredNodes));

        if (count($filteredNodes) > $maxCount) {
            $filteredNodes = array_slice($filteredNodes, 0, $maxCount);
        }

        return $filteredNodes;
    }

    function sanitizeJsonResponse(string $response): string {
        $response = trim($response);

        $response = preg_replace('/^```(?:json)?\s*/i', '', $response);
        $response = preg_replace('/\s*```$/', '', $response);
        $response = trim($response);

        if ($response === '') {
            return '';
        }

        if ($response[0] !== '[') {
            $response = '[' . $response;
        }
        if (substr($response, -1) !== ']') {
            $response .= ']';
        }

        $response = preg_replace('/\}\]\[\{\s*/', '},{', $response);

        $response = str_replace("'", '"', $response);

        $response = preg_replace('/,\s*([\]}])/m', '$1', $response);

        $response = preg_replace('/([{,])(\s*)(\w+):/', '$1"$3":', $response);

        return $response;
    }

    function requestCoordsFromGPT ($prompt) {
        $apiKey = $_ENV['OPEN_AI_KEY'] ?? '';

        if ($apiKey === '') {
            return ['error' => 'OpenAI API key is not configured'];
        }

        $data = [
            'model' => $_ENV['OPEN_AI_MODEL'] ?? 'gpt-6-luna',
            'messages' => [
                ['role' => 'developer', 'content' => 'You are an expert geographer who provides the most accurate latitude and longitude coordinates for historical events. Think before answering.'],
                ['role' => 'user', 'content' => $prompt],
            ],
            'reasoning_effort' => 'none',
            'temperature' => 0.2,
            'stream' => true,
        ];

        $ch = curl_init('https://api.openai.com/v1/chat/completions');

        if (!$ch) {
            return ['error' => 'Unable to initialize OpenAI request'];
        }

        curl_setopt($ch, CURLOPT_POST, true);
        curl_setopt($ch, CURLOPT_RETURNTRANSFER, false);
        curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 10);
        curl_setopt($ch, CURLOPT_TIMEOUT, 60);
        curl_setopt($ch, CURLOPT_HTTPHEADER, [
            'Authorization: Bearer ' . $apiKey,
            'Content-Type: application/json',
        ]);
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($data));

        $fullResponse = '';

        curl_setopt($ch, CURLOPT_WRITEFUNCTION, function ($ch, $chunk) use (&$fullResponse) {
            $fullResponse .= $chunk;
            return strlen($chunk);
        });

        curl_exec($ch);

        $curlErrno = curl_errno($ch);
        $curlError = curl_error($ch);
        $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        if ($curlErrno) {
            return ['error' => 'OpenAI request failed: ' . $curlError];
        }

        $fullResponse = trim($fullResponse);

        if ($fullResponse === '') {
            return ['error' => 'OpenAI API returned an empty response (HTTP ' . $httpCode . ')'];
        }

        $extractedContent = [];
        $lines = preg_split('/\r\n|\r|\n/', $fullResponse);
        $sawStreamEvent = false;

        foreach ($lines as $line) {
            $line = trim($line);

            if (!str_starts_with($line, 'data:')) {
                continue;
            }

            $sawStreamEvent = true;
            $jsonStr = trim(substr($line, 5));

            if ($jsonStr === '' || $jsonStr === '[DONE]') {
                continue;
            }

            $jsonData = json_decode($jsonStr, true);

            if (!is_array($jsonData)) {
                continue;
            }

            if (isset($jsonData['error'])) {
                $message = is_array($jsonData['error'])
                    ? ($jsonData['error']['message'] ?? json_encode($jsonData['error']))
                    : $jsonData['error'];
                return ['error' => 'OpenAI API error: ' . $message];
            }

            if (isset($jsonData['choices'][0]['delta']['content']) && is_string($jsonData['choices'][0]['delta']['content'])) {
                $extractedContent[] = $jsonData['choices'][0]['delta']['content'];
            }
        }

        if (!$sawStreamEvent) {
            $decodedResponse = json_decode($fullResponse, true);

            if (is_array($decodedResponse)) {
                if (isset($decodedResponse['error'])) {
                    $message = is_array($decodedResponse['error'])
                        ? ($decodedResponse['error']['message'] ?? json_encode($decodedResponse['error']))
                        : $decodedResponse['error'];
                    return ['error' => 'OpenAI API error: ' . $message];
                }

                if (isset($decodedResponse['choices'][0]['message']['content']) && is_string($decodedResponse['choices'][0]['message']['content'])) {
                    $extractedContent[] = $decodedResponse['choices'][0]['message']['content'];
                }
            }
        }

        if ($httpCode < 200 || $httpCode >= 300) {
            return ['error' => 'OpenAI API returned HTTP ' . $httpCode];
        }

        $content = trim(implode('', $extractedContent));

        if ($content === '') {
            return ['error' => 'OpenAI API returned no coordinate content'];
        }

        $sanitizedResponse = sanitizeJsonResponse($content);

        if ($sanitizedResponse === '') {
            return ['error' => 'OpenAI returned an empty JSON response'];
        }

        return decodeResponse($sanitizedResponse);
    }

    global $wikipedia_db;


    function updateEventsInDB ($failedEvents, $completedEvents) {
        global $wikipedia_db;

        if (count($failedEvents)) {
            $query = "UPDATE events 
                        SET gpt_retries = CASE 
                            WHEN gpt_retries IS NULL THEN 1
                            ELSE gpt_retries + 1
                        END
                        WHERE title = :title AND event_year = :event_year";

            try {
                $stmt = $wikipedia_db->prepare($query);
                if (!$stmt) {
                    error_log('Failed to prepare gpt_retries update: ' . json_encode($wikipedia_db->errorInfo()));
                } else {
                    foreach ($failedEvents as $event) {
                        $params = [
                            ':title' => $event['title'],
                            ':event_year' => $event['event_year'],
                        ];

                        try {
                            $stmt->execute($params);
                        } catch (Throwable $e) {
                            error_log('Failed to update gpt_retries for "' . $event['title'] . '": ' . $e->getMessage());
                            retryFailedDBExecution($stmt, $params);
                        }
                    }
                }
            } catch (Throwable $e) {
                error_log('Failed to set up gpt_retries update: ' . $e->getMessage());
            }
        }

        if (count($completedEvents)) {
            $query = "UPDATE events SET latitude = :latitude, longitude = :longitude WHERE title = :title AND event_date = :event_date";

            try {
                $stmt = $wikipedia_db->prepare($query);
                if (!$stmt) {
                    error_log('Failed to prepare coordinate update: ' . json_encode($wikipedia_db->errorInfo()));
                } else {
                    foreach ($completedEvents as $event) {
                        if (isset($event['latitude']) && isset($event['longitude']) &&
                            is_numeric($event['latitude']) && is_numeric($event['longitude']) &&
                            (float)$event['latitude'] >= -90 && (float)$event['latitude'] <= 90 &&
                            (float)$event['longitude'] >= -180 && (float)$event['longitude'] <= 180) {
                            $params = [
                                ':latitude' => $event['latitude'],
                                ':longitude' => $event['longitude'],
                                ':title' => $event['title'],
                                ':event_date' => $event['event_date'],
                            ];
                            try {
                                $stmt->execute($params);
                            } catch (Throwable $e) {
                                error_log('Failed to update coordinates for "' . $event['title'] . '": ' . $e->getMessage());
                                retryFailedDBExecution($stmt, $params);
                            }
                        }
                    }
                }
            } catch (Throwable $e) {
                error_log('Failed to set up coordinate update: ' . $e->getMessage());
            }
        }
    }

    function requestCoordsWithEvents ($events) {
        $eventBatches = array_chunk($events, 10);

        $allCompletedEvents = [];

        foreach ($eventBatches as $eventBatch) {
            $completedEvents = [];
            $failedEvents = [];

            $prompt = "Identify the geographical location where the event took place and provide only latitude and longitude. If the exact location is unknown, provide lat/long of the country.  Respond in **JSON format as a flat array**, with only `lat` and `long` keys, like this:  [{'lat': 'value', 'long': 'value'}]. Strictly **do not** include location names, comments, or any extra text.";


            foreach ($eventBatch as $event) {
                $prompt .= " - Event: {$event['title']}, Year: {$event['event_year']}\n ";
            }

            $arrayOfCoords = requestCoordsFromGPT($prompt);

            if (!is_array($arrayOfCoords) || isset($arrayOfCoords['error'])) {
                error_log('OpenAI coordinates request failed: ' . json_encode($arrayOfCoords));
                $failedEvents = $eventBatch;
                updateEventsInDB($failedEvents, $completedEvents);
                continue;
            }

            foreach ($eventBatch as $index => $event) {
                if (
                    !isset($arrayOfCoords[$index]) ||
                    !is_array($arrayOfCoords[$index]) ||
                    !isset($arrayOfCoords[$index]['lat'], $arrayOfCoords[$index]['long']) ||
                    !is_numeric($arrayOfCoords[$index]['lat']) ||
                    !is_numeric($arrayOfCoords[$index]['long'])
                ) {
                    $failedEvents[] = $event;
                    continue;
                }

                $latitude = (float)$arrayOfCoords[$index]['lat'];
                $longitude = (float)$arrayOfCoords[$index]['long'];

                if (
                    !is_finite($latitude) ||
                    !is_finite($longitude) ||
                    $latitude < -90 ||
                    $latitude > 90 ||
                    $longitude < -180 ||
                    $longitude > 180
                ) {
                    $failedEvents[] = $event;
                    continue;
                }

                $event['latitude'] = $latitude;
                $event['longitude'] = $longitude;

                $completedEvents[] = $event;
            }

            updateEventsInDB($failedEvents, $completedEvents);

            $allCompletedEvents = array_merge(
                $allCompletedEvents,
                $completedEvents
            );
        }

        return $allCompletedEvents;
    }
