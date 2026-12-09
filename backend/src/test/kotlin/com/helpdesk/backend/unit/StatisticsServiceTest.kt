package com.helpdesk.backend.unit

import com.helpdesk.backend.statistics.StatisticsService
import com.helpdesk.backend.ticket.Priority
import com.helpdesk.backend.ticket.TicketRepository
import com.helpdesk.backend.ticket.TicketStatus
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.mockito.Mockito.mock
import org.mockito.Mockito.`when`
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset

class StatisticsServiceTest {

    private val tickets: TicketRepository = mock(TicketRepository::class.java)
    // Фиксированный момент: 8 декабря 2026, 15:30 UTC
    private val clock = Clock.fixed(Instant.parse("2026-12-08T15:30:00Z"), ZoneOffset.UTC)
    private val service = StatisticsService(tickets, clock)

    // Начало суток по UTC для фиксированного clock
    private val dayStart = Instant.parse("2026-12-08T00:00:00Z")

    // Тот же список открытых статусов, что использует сервис
    private val openStatuses = listOf(
        TicketStatus.NEW,
        TicketStatus.IN_PROGRESS,
        TicketStatus.WAITING_FOR_USER,
    )

    @Test
    fun overviewUsesStartOfUtcDayAsTodayBoundary() {
        `when`(tickets.countByStatusIn(openStatuses)).thenReturn(43L)
        `when`(tickets.countByPriorityAndStatusIn(Priority.CRITICAL, openStatuses)).thenReturn(3L)
        `when`(tickets.countByCreatedAtGreaterThanEqual(dayStart)).thenReturn(27L)
        `when`(tickets.countByResolvedAtGreaterThanEqual(dayStart)).thenReturn(21L)
        `when`(tickets.averageResolutionMinutes()).thenReturn(84.5)

        val result = service.overview()

        assertThat(result.openTickets).isEqualTo(43L)
        assertThat(result.criticalOpen).isEqualTo(3L)
        assertThat(result.createdToday).isEqualTo(27L)
        assertThat(result.resolvedToday).isEqualTo(21L)
        assertThat(result.averageResolutionMinutes).isEqualTo(84.5)
    }

    @Test
    fun averageIsNullWhenNothingIsResolved() {
        `when`(tickets.countByStatusIn(openStatuses)).thenReturn(0L)
        `when`(tickets.countByPriorityAndStatusIn(Priority.CRITICAL, openStatuses)).thenReturn(0L)
        `when`(tickets.countByCreatedAtGreaterThanEqual(dayStart)).thenReturn(0L)
        `when`(tickets.countByResolvedAtGreaterThanEqual(dayStart)).thenReturn(0L)
        `when`(tickets.averageResolutionMinutes()).thenReturn(null)

        assertThat(service.overview().averageResolutionMinutes).isNull()
    }
}