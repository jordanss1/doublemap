<?php

set_error_handler(function ($errno, $errstr, $errfile, $errline) {
        if (!(error_reporting() & $errno)) {
            return false;
        }

        error_log("PHP error [$errno]: $errstr in $errfile on line $errline");

        if (in_array($errno, [E_NOTICE, E_USER_NOTICE, E_DEPRECATED, E_USER_DEPRECATED], true)) {
            return false;
        }

        http_response_code(500);
        header('Content-Type: application/json');
        echo json_encode([
            "error" => "Server Error",
            "details" => "An unexpected error occurred"
        ]);
        exit();
    });

set_exception_handler(function ($exception) {
        error_log("Unhandled exception: " . $exception->getMessage());

        http_response_code(500);
        header('Content-Type: application/json');
        echo json_encode([
            "error" => "Server Error",
            "details" => "An unexpected error occurred"
        ]);
        exit();
    });
