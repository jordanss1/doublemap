<?php
    header('Content-Type: application/json');
    require_once __DIR__ . "/database.php";
    require_once __DIR__ . "/../functions.php";

    global $wikipedia_db;

    function retryFailedDBExecution ($stmt, $params = null) {
        $maxRetries = 3;
        $attempts = 0;
        $success = false;
    
        while ($attempts < $maxRetries && !$success) {
            try {
                if ($params !== null) {
                    $stmt->execute($params); 
                } else {
                    $stmt->execute(); 
                }

                $success = true; 
            } catch (PDOException $e) {
                $attempts++;

                if ($attempts < $maxRetries) {
                    sleep(1); 
                } 
            }
        }
    }

    function selectEventsFromDB($day, $month) {
        global $wikipedia_db;

        $query = "SELECT 
                *, CAST(latitude AS DOUBLE) AS latitude, CAST(longitude AS DOUBLE) AS longitude 
                FROM events 
                WHERE event_day = :event_day AND event_month = :event_month";

        $stmt = $wikipedia_db->prepare($query);

        stmtErrorCheck($stmt, $wikipedia_db, true);

        $stmt->bindParam(':event_day', $day, PDO::PARAM_INT);
        $stmt->bindParam(':event_month', $month, PDO::PARAM_INT);

        try {
            $stmt->execute();
        } catch (PDOException $e) {
            retryFailedDBExecution($stmt);
        }

        $results = $stmt->fetchAll(PDO::FETCH_ASSOC);

        if ($results === false){
            $error = $stmt->errorInfo();

            error_log("Failure retreiving wiki events: $error[2]");

            http_response_code(500);
            echo json_encode(["error" => "SQL has failed fetching wikipedia events", "details" => "Problem retrieving events try again"]);
            exit;
        }

        return $results;
    }

    function fetchAndUpdateEventsFromDB($day, $month, $action) {
        global $wikipedia_db;

        $results = selectEventsFromDB($day, $month);

        if ($action === 'fetch') {
            return $results;
        }

        $eventsWithoutCoords = array_values(array_filter($results, function ($event) {
            return (!isset($event['gpt_retries']) || (is_numeric($event['gpt_retries']) && $event['gpt_retries'] < 10)) 
           && $event['latitude'] === null 
           && $event['longitude'] === null;
        }));

        if (!count($eventsWithoutCoords)) {
            return ['complete' => true, 'data' => array_values($results)];
        } 

        $completedEvents = requestCoordsWithEvents($eventsWithoutCoords);

        $results = selectEventsFromDB($day, $month);

        $resolvedByKey = [];
        foreach ((array)$completedEvents as $completedEvent) {
            $key = ($completedEvent['title'] ?? '') . '|' . ($completedEvent['event_date'] ?? '');
            $resolvedByKey[$key] = $completedEvent;
        }

        foreach ($results as &$resultEvent) {
            $key = ($resultEvent['title'] ?? '') . '|' . ($resultEvent['event_date'] ?? '');

            if (
                isset($resolvedByKey[$key]) &&
                ($resultEvent['latitude'] === null || $resultEvent['longitude'] === null)
            ) {
                $resultEvent['latitude'] = $resolvedByKey[$key]['latitude'];
                $resultEvent['longitude'] = $resolvedByKey[$key]['longitude'];
            }
        }
        unset($resultEvent);

        $complete = true;

        foreach ($results as $event) {
            if ((!isset($event['gpt_retries']) || (is_numeric($event['gpt_retries']) && $event['gpt_retries'] < 10))
            && $event['latitude'] === null 
            && $event['longitude'] === null) {
                $complete = false;
                break;
            }
        };

        return ['complete' => $complete, 'data' => array_values($results)];
    }

        

     

    function addEventsToDB ($events) {
        global $wikipedia_db;

        if (!count($events)) {
            return;
        }

        $query = "INSERT IGNORE INTO events (title, event_date, event_day, event_month, event_year, latitude, longitude, thumbnail, thumbnail_width, thumbnail_height)
        VALUES ";

        $values = [];
        $placeholders = [];

        foreach ($events as $index => $event) {
            $placeholders[] = "(:title{$index}, :event_date{$index}, :event_day{$index}, :event_month{$index}, :event_year{$index}, :latitude{$index}, :longitude{$index}, :thumbnail{$index}, :thumbnail_width{$index}, :thumbnail_height{$index})";
            
            $values[":title{$index}"] = $event['title'];
            $values[":event_date{$index}"] = $event['event_date'];
            $values[":event_day{$index}"] = $event['event_day'];
            $values[":event_month{$index}"] = $event['event_month'];
            $values[":event_year{$index}"] = $event['event_year'];
            $values[":latitude{$index}"] = $event['latitude'];
            $values[":longitude{$index}"] = $event['longitude'];
            $values[":thumbnail{$index}"] = $event['thumbnail'];
            $values[":thumbnail_width{$index}"] = $event['thumbnail_width'];
            $values[":thumbnail_height{$index}"] = $event['thumbnail_height'];
        }

        $query .= implode(', ', $placeholders);

        try {
            $stmt = $wikipedia_db->prepare($query);
            if (!$stmt) {
                $error = $wikipedia_db->errorInfo();
                error_log('Wikipedia events batch insert prepare error: ' . json_encode($error));
                throw new RuntimeException('Wikipedia events batch insert prepare failed');
            }

            $result = $stmt->execute($values);

            if ($result === false) {
                $error = $stmt->errorInfo();
                error_log('Wikipedia events batch insert returned false: ' . json_encode($error));
                throw new RuntimeException('Wikipedia events batch insert failed');
            }
        } catch (Throwable $e) {
            error_log('Wikipedia events batch insert error: ' . $e->getMessage());

            // Fall back to inserting one event at a time so one bad row does
            // not prevent the rest of the date's events from being returned.
            foreach ($events as $eventIndex => $event) {
                $singleQuery = "INSERT IGNORE INTO events (title, event_date, event_day, event_month, event_year, latitude, longitude, thumbnail, thumbnail_width, thumbnail_height)
                    VALUES (:title, :event_date, :event_day, :event_month, :event_year, :latitude, :longitude, :thumbnail, :thumbnail_width, :thumbnail_height)";

                try {
                    $singleStmt = $wikipedia_db->prepare($singleQuery);
                    if (!$singleStmt) {
                        $error = $wikipedia_db->errorInfo();
                        error_log('Wikipedia event single insert prepare error for event ' . $eventIndex . ': ' . json_encode($error));
                        continue;
                    }

                    $singleResult = $singleStmt->execute([
                        ':title' => $event['title'],
                        ':event_date' => $event['event_date'],
                        ':event_day' => $event['event_day'],
                        ':event_month' => $event['event_month'],
                        ':event_year' => $event['event_year'],
                        ':latitude' => $event['latitude'],
                        ':longitude' => $event['longitude'],
                        ':thumbnail' => $event['thumbnail'],
                        ':thumbnail_width' => $event['thumbnail_width'],
                        ':thumbnail_height' => $event['thumbnail_height'],
                    ]);

                    if ($singleResult === false) {
                        $error = $singleStmt->errorInfo();
                        error_log('Wikipedia event single insert returned false for event ' . $eventIndex . ': ' . json_encode($error));
                    }
                } catch (Throwable $singleError) {
                    error_log('Wikipedia event single insert error for event ' . $eventIndex . ': ' . $singleError->getMessage());
                }
            }
        }
    }