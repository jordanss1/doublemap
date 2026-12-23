<?php

    $map_dsn = "mysql:host={$_ENV['DB_HOST']};port={$_ENV['DB_PORT']};dbname=map";
    $username = $_ENV['DB_USERNAME'];
    $password = $_ENV['DB_PASS'];

    try {
        $map_db = new PDO($map_dsn, $username, $password);
    } catch (PDOException $err) {
        error_log('Map DB connection error: ' . $err->getMessage());
        http_response_code(500);
        echo json_encode(["error" => "Database unavailable", "details" => "Error initializing map DB connection"]);
        exit;
    }

    $wikipedia_dsn = "mysql:host={$_ENV['DB_HOST']};port={$_ENV['DB_PORT']};dbname=wikipedia";

    try {
        $wikipedia_db = new PDO($wikipedia_dsn, $username, $password);
    } catch (PDOException $err) {
        error_log('Wikipedia DB connection error: ' . $err->getMessage());
        http_response_code(500);
        echo json_encode(["error" => "Database unavailable", "details" => "Error initializing wikipedia DB connection"]);
        exit;
    }