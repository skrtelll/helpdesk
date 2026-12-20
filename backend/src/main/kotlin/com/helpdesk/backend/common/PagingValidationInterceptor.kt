package com.helpdesk.backend.common

import com.fasterxml.jackson.databind.ObjectMapper
import jakarta.servlet.http.HttpServletRequest
import jakarta.servlet.http.HttpServletResponse
import org.springframework.stereotype.Component
import org.springframework.web.servlet.HandlerInterceptor
import java.time.Instant

@Component
class PagingValidationInterceptor(private val mapper: ObjectMapper) : HandlerInterceptor {

    override fun preHandle(req: HttpServletRequest, res: HttpServletResponse, handler: Any): Boolean {
        val violations = mutableListOf<FieldViolation>()

        req.getParameter("page")?.let { raw ->
            val page = raw.toIntOrNull()
            if (page == null || page < 0) violations += FieldViolation("page", "must be integer >= 0")
        }

        req.getParameter("size")?.let { raw ->
            val size = raw.toIntOrNull()
            if (size == null || size !in 1..MAX_PAGE_SIZE) {
                violations += FieldViolation("size", "must be integer in 1..$MAX_PAGE_SIZE")
            }
        }

        req.getParameterValues("sort")?.forEach { raw ->
            val direction = raw.split(",").getOrNull(1)
            if (direction != null && direction.lowercase() !in setOf("asc", "desc")) {
                violations += FieldViolation("sort", "invalid direction: $direction")
            }
        }

        if (violations.isEmpty()) return true

        res.status = 422
        res.contentType = "application/json"
        res.characterEncoding = "UTF-8"
        mapper.writeValue(
            res.writer,
            ApiError(
                timestamp = Instant.now(),
                status = 422,
                code = "VALIDATION_FAILED",
                message = "Некорректные параметры запроса",
                path = req.requestURI,
                fieldErrors = violations,
            ),
        )
        return false
    }

    companion object {
        const val MAX_PAGE_SIZE = 100
    }
}