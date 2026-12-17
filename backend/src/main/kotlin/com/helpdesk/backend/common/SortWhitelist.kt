package com.helpdesk.backend.common

import org.springframework.data.domain.Pageable

object SortWhitelist {
    fun validate(pageable: Pageable, allowed: Set<String>) {
        val violations: List<FieldViolation> = pageable.sort
            .filter { it.property !in allowed }
            .map { FieldViolation("sort", "unknown field: ${it.property}") }
            .toList()
        if (violations.isNotEmpty()) throw ValidationFailedException(violations)
    }
}