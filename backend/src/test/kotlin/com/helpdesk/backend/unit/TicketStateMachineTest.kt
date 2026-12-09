package com.helpdesk.backend.unit

import com.helpdesk.backend.common.ConflictException
import com.helpdesk.backend.ticket.TicketAction
import com.helpdesk.backend.ticket.TicketStateMachine
import com.helpdesk.backend.ticket.TicketStatus
import org.assertj.core.api.Assertions.assertThat
import org.assertj.core.api.Assertions.assertThatThrownBy
import org.junit.jupiter.api.Test

class TicketStateMachineTest {

    private val allowed = listOf(
        Triple(TicketStatus.NEW, TicketAction.TAKE, TicketStatus.IN_PROGRESS),
        Triple(TicketStatus.NEW, TicketAction.ASSIGN, TicketStatus.IN_PROGRESS),
        Triple(TicketStatus.NEW, TicketAction.CANCEL, TicketStatus.CANCELLED),
        Triple(TicketStatus.IN_PROGRESS, TicketAction.REQUEST_INFO, TicketStatus.WAITING_FOR_USER),
        Triple(TicketStatus.WAITING_FOR_USER, TicketAction.RESUME, TicketStatus.IN_PROGRESS),
        Triple(TicketStatus.IN_PROGRESS, TicketAction.RESOLVE, TicketStatus.RESOLVED),
        Triple(TicketStatus.RESOLVED, TicketAction.REOPEN, TicketStatus.IN_PROGRESS),
        Triple(TicketStatus.RESOLVED, TicketAction.CLOSE, TicketStatus.CLOSED),
    )

    @Test
    fun allowedTransitionsProduceExpectedStatus() {
        allowed.forEach { (from, action, to) ->
            assertThat(TicketStateMachine.next(from, action)).isEqualTo(to)
        }
    }

    @Test
    fun everyOtherPairIsRejectedWithConflict() {
        val allowedPairs = allowed.map { it.first to it.second }.toSet()
        for (from in TicketStatus.values()) {
            for (action in TicketAction.values()) {
                if ((from to action) in allowedPairs) continue
                assertThatThrownBy { TicketStateMachine.next(from, action) }
                    .isInstanceOf(ConflictException::class.java)
            }
        }
    }

    @Test
    fun actionForMapsOnlyPatchableTransitions() {
        assertThat(TicketStateMachine.actionFor(TicketStatus.IN_PROGRESS, TicketStatus.WAITING_FOR_USER))
            .isEqualTo(TicketAction.REQUEST_INFO)
        assertThat(TicketStateMachine.actionFor(TicketStatus.RESOLVED, TicketStatus.IN_PROGRESS))
            .isEqualTo(TicketAction.REOPEN)
        assertThat(TicketStateMachine.actionFor(TicketStatus.NEW, TicketStatus.CANCELLED)).isNull()
    }
}