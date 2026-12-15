package com.helpdesk.backend.statistics

import com.helpdesk.backend.ticket.Priority
import com.helpdesk.backend.ticket.TicketRepository
import com.helpdesk.backend.ticket.TicketStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Clock
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

private val OPEN_STATUSES = listOf(
    TicketStatus.NEW,
    TicketStatus.IN_PROGRESS,
    TicketStatus.WAITING_FOR_USER,
)

data class StatisticsOverview(
    val openTickets: Long,
    val createdToday: Long,
    val resolvedToday: Long,
    val criticalOpen: Long,
    val averageResolutionMinutes: Double?,
)

@Service
@Transactional(readOnly = true)
class StatisticsService(
    private val tickets: TicketRepository,
    private val clock: Clock,
) {
    fun overview(): StatisticsOverview {
        val startOfToday: Instant = LocalDate.now(clock.withZone(ZoneOffset.UTC))
            .atStartOfDay(ZoneOffset.UTC)
            .toInstant()
        return StatisticsOverview(
            openTickets = tickets.countByStatusIn(OPEN_STATUSES),
            createdToday = tickets.countByCreatedAtGreaterThanEqual(startOfToday),
            resolvedToday = tickets.countByResolvedAtGreaterThanEqual(startOfToday),
            criticalOpen = tickets.countByPriorityAndStatusIn(Priority.CRITICAL, OPEN_STATUSES),
            averageResolutionMinutes = tickets.averageResolutionMinutes(),
        )
    }
}