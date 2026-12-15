package com.helpdesk.backend.unit

import com.helpdesk.backend.common.ConflictException
import com.helpdesk.backend.ticket.Ticket
import com.helpdesk.backend.ticket.TicketAction
import com.helpdesk.backend.ticket.TicketStatus
import org.assertj.core.api.Assertions.assertThat
import org.assertj.core.api.Assertions.assertThatThrownBy
import org.junit.jupiter.api.Test
import java.time.Instant

class TicketTransitionTest {

    private val now = Instant.parse("2026-12-08T10:00:00Z")

    private fun ticketIn(status: TicketStatus): Ticket = Ticket().apply { this.status = status }

    @Test
    fun resolveSetsResolvedAt() {
        val ticket = ticketIn(TicketStatus.IN_PROGRESS)
        ticket.transition(TicketAction.RESOLVE, now)
        assertThat(ticket.status).isEqualTo(TicketStatus.RESOLVED)
        assertThat(ticket.resolvedAt).isEqualTo(now)
    }

    @Test
    fun reopenClearsResolvedAt() {
        val ticket = ticketIn(TicketStatus.RESOLVED).apply { resolvedAt = now }
        ticket.transition(TicketAction.REOPEN, now)
        assertThat(ticket.status).isEqualTo(TicketStatus.IN_PROGRESS)
        assertThat(ticket.resolvedAt).isNull()
    }

    @Test
    fun closeSetsClosedAt() {
        val ticket = ticketIn(TicketStatus.RESOLVED).apply { resolvedAt = now }
        ticket.transition(TicketAction.CLOSE, now)
        assertThat(ticket.status).isEqualTo(TicketStatus.CLOSED)
        assertThat(ticket.closedAt).isEqualTo(now)
    }

    @Test
    fun cancelSetsCancelledAt() {
        val ticket = ticketIn(TicketStatus.NEW)
        ticket.transition(TicketAction.CANCEL, now)
        assertThat(ticket.status).isEqualTo(TicketStatus.CANCELLED)
        assertThat(ticket.cancelledAt).isEqualTo(now)
    }

    @Test
    fun invalidTransitionThrowsAndKeepsStatusAndTimestamps() {
        val ticket = ticketIn(TicketStatus.NEW)
        assertThatThrownBy { ticket.transition(TicketAction.RESOLVE, now) }
            .isInstanceOf(ConflictException::class.java)
        assertThat(ticket.status).isEqualTo(TicketStatus.NEW)
        assertThat(ticket.resolvedAt).isNull()
    }
}