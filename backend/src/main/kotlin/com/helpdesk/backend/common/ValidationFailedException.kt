package com.helpdesk.backend.common

class ValidationFailedException(
    val fieldErrors: List<FieldViolation>,
    message: String = "Некорректные данные",
) : RuntimeException(message)