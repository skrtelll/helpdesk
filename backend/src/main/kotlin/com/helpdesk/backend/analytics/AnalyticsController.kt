package com.helpdesk.backend.analytics

import com.helpdesk.backend.common.BadRequestException
import com.helpdesk.backend.common.NotFoundException
import com.helpdesk.backend.common.PageResponse
import com.helpdesk.backend.ticket.Priority
import com.helpdesk.backend.ticket.TicketStatus
import org.springframework.format.annotation.DateTimeFormat
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import java.time.LocalDate
import java.time.temporal.ChronoUnit
import java.util.UUID

@RestController
@RequestMapping("/api/v1/analytics")
class AnalyticsController(private val db: AnalyticsDatabase) {
    @GetMapping("/overview")
    fun overview(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) from: LocalDate, @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) to: LocalDate): Map<String, Any?> {
        val params = period(from, to)
        return mapOf(
            "loadedThrough" to db.jdbc.queryForList(
                "SELECT loaded_through FROM analytics.etl_watermark WHERE pipeline = 'helpdesk'", emptyMap<String, Any>(),
            ).firstOrNull()?.get("loaded_through"),
            "days" to db.jdbc.queryForList(
                """
                SELECT date, tickets_created, tickets_resolved, tickets_closed, open_tickets,
                       critical_tickets, avg_resolution_time_seconds
                FROM analytics.support_daily_metrics WHERE date BETWEEN :from AND :to ORDER BY date
                """, params,
            ),
        )
    }

    @GetMapping("/agents")
    fun agents(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) from: LocalDate, @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) to: LocalDate) = db.jdbc.queryForList(
        """
        SELECT m.date, m.support_agent_id, u.display_name, m.assigned_count, m.resolved_count,
               m.avg_resolution_time_seconds, m.active_tickets
        FROM analytics.support_agent_metrics m
        JOIN analytics.dim_support_agent u ON u.user_id = m.support_agent_id
        WHERE m.date BETWEEN :from AND :to ORDER BY m.date DESC, u.display_name, u.user_id
        """, period(from, to),
    )

    @GetMapping("/tickets")
    fun tickets(
        @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) from: LocalDate,
        @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) to: LocalDate,
        @RequestParam(required = false) number: String?,
        @RequestParam(required = false) status: TicketStatus?,
        @RequestParam(required = false) priority: Priority?,
        @RequestParam(required = false) category: String?,
        @RequestParam(required = false) assignee: String?,
        @RequestParam(defaultValue = "created") dateBy: String,
        @RequestParam(defaultValue = "newest") sort: String,
        @RequestParam(defaultValue = "0") page: Int,
        @RequestParam(defaultValue = "20") size: Int,
    ): PageResponse<Map<String, Any?>> {
        val params = period(from, to).toMutableMap()
        if (page < 0 || size !in 1..100) bad("Недопустимый номер или размер страницы")
        val dateFilter = when (dateBy) {
            "created" -> "(t.source_created_at AT TIME ZONE 'UTC')::date BETWEEN :from AND :to"
            "closed" -> "(t.closed_at AT TIME ZONE 'UTC')::date BETWEEN :from AND :to"
            "resolved" -> """EXISTS (SELECT 1 FROM analytics.fact_ticket_events e
                WHERE e.ticket_id = t.ticket_id AND e.event_type = 'TICKET_RESOLVED'
                AND (e.created_at AT TIME ZONE 'UTC')::date BETWEEN :from AND :to)"""
            else -> bad("Недопустимый способ отбора по датам")
        }
        val direction = when (sort) {
            "newest" -> "DESC"
            "oldest" -> "ASC"
            else -> bad("Недопустимая сортировка")
        }
        val filters = mutableListOf(dateFilter)
        fun filter(value: String?, name: String, condition: String) {
            val term = value?.trim().orEmpty()
            if (term.isEmpty()) return
            if (term.length > 100) bad("Слишком длинное значение фильтра")
            params[name] = term
            filters += condition
        }
        filter(number, "number", "strpos(lower(t.ticket_number), lower(:number)) > 0")
        filter(status?.name, "status", "t.status = :status")
        filter(priority?.name, "priority", "t.priority = :priority")
        filter(category, "category", "strpos(lower(c.name), lower(:category)) > 0")
        filter(assignee, "assignee", "strpos(lower(u.display_name), lower(:assignee)) > 0")
        val where = filters.joinToString(" AND ")
        val total = db.jdbc.queryForObject("SELECT count(*) $joins WHERE $where", params, Long::class.java) ?: 0L
        params["limit"] = size
        params["offset"] = page.toLong() * size
        val rows = db.jdbc.queryForList(
            "$ticketColumns $joins WHERE $where ORDER BY t.source_created_at $direction, t.ticket_id $direction LIMIT :limit OFFSET :offset",
            params,
        )
        return PageResponse(rows, page, size, total, ((total + size - 1) / size).toInt())
    }

    @GetMapping("/tickets/{id}")
    fun ticket(@PathVariable id: UUID): Map<String, Any?> {
        val params = mapOf("id" to id)
        val ticket = db.jdbc.queryForList("$ticketColumns $joins WHERE t.ticket_id = :id", params)
            .firstOrNull() ?: throw NotFoundException("Заявка не найдена в аналитике")
        return mapOf(
            "ticket" to ticket,
            "events" to db.jdbc.queryForList(
                """
                SELECT event_id, event_type, field_name, created_at FROM analytics.fact_ticket_events
                WHERE ticket_id = :id ORDER BY created_at, event_id
                """, params,
            ),
            "comments" to db.jdbc.queryForObject(
                "SELECT count(*) FROM analytics.fact_ticket_comments WHERE ticket_id = :id", params, Long::class.java,
            ),
        )
    }

    private fun period(from: LocalDate, to: LocalDate): Map<String, Any> {
        if (ChronoUnit.DAYS.between(from, to) !in 0..365) bad("Выберите период не длиннее 366 дней")
        return mapOf("from" to from, "to" to to)
    }

    private fun bad(message: String): Nothing = throw BadRequestException("INVALID_ANALYTICS_FILTER", message)

    private companion object {
        const val ticketColumns = """SELECT t.ticket_id, t.ticket_number, t.status, t.priority,
            c.name AS category, u.display_name AS assignee, t.source_created_at AS created_at,
            t.resolved_at, t.closed_at, t.resolution_time_seconds"""
        const val joins = """FROM analytics.fact_tickets t
            JOIN analytics.dim_category c ON c.category_id = t.category_id
            LEFT JOIN analytics.dim_user u ON u.user_id = t.assignee_id"""
    }
}
