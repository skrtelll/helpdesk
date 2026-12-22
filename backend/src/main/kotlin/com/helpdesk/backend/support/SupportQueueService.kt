package com.helpdesk.backend.support

import com.helpdesk.backend.category.Category
import com.helpdesk.backend.common.PageResponse
import com.helpdesk.backend.common.SortWhitelist
import com.helpdesk.backend.ticket.Priority
import com.helpdesk.backend.ticket.Ticket
import com.helpdesk.backend.ticket.TicketOrdering
import com.helpdesk.backend.ticket.TicketRepository
import com.helpdesk.backend.ticket.TicketStatus
import com.helpdesk.backend.ticket.TicketSummary
import com.helpdesk.backend.ticket.toSummary
import com.helpdesk.backend.user.User
import jakarta.persistence.criteria.CriteriaBuilder
import jakarta.persistence.criteria.Expression
import jakarta.persistence.criteria.Predicate
import org.springframework.data.domain.PageRequest
import org.springframework.data.domain.Pageable
import org.springframework.data.domain.Sort
import org.springframework.data.jpa.domain.Specification
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.util.UUID

private val QUEUE_STATUSES = listOf(
    TicketStatus.NEW,
    TicketStatus.IN_PROGRESS,
    TicketStatus.WAITING_FOR_USER,
    TicketStatus.RESOLVED,
)
private val QUEUE_SORT_FIELDS = setOf("createdAt", "updatedAt", "priority", "status", "number", "title")

@Service
@Transactional(readOnly = true)
class SupportQueueService(private val tickets: TicketRepository) {

    /** Очередь открытых заявок. Порядок по умолчанию: критичные сверху, затем более старые. */
    fun queue(
        category: String?,
        priority: Priority?,
        unassignedOnly: Boolean,
        pageable: Pageable,
    ): PageResponse<TicketSummary> {
        SortWhitelist.validate(pageable, QUEUE_SORT_FIELDS)
        val requested = pageable.sort.toList()

        val spec = Specification<Ticket> { root, query, cb ->
            val predicates = mutableListOf<Predicate>(root.get<TicketStatus>("status").`in`(QUEUE_STATUSES))
            category?.let { predicates += cb.equal(root.get<Category>("category").get<String>("code"), it) }
            priority?.let { predicates += cb.equal(root.get<Priority>("priority"), it) }
            if (unassignedOnly) predicates += cb.isNull(root.get<User>("assignee"))

            if (query != null && query.resultType != Long::class.java) {
                query.orderBy(TicketOrdering.orders(requested, TicketOrdering.DEFAULT_QUEUE, root, cb))
            }
            cb.and(*predicates.toTypedArray())
        }

        val unsorted = PageRequest.of(pageable.pageNumber, pageable.pageSize)
        return PageResponse.of(tickets.findAll(spec, unsorted).map { it.toSummary() })
    }

    /** Заявки, назначенные текущему сотруднику. Без status — все открытые. */
    fun myTickets(current: User, status: TicketStatus?, pageable: Pageable): PageResponse<TicketSummary> {
        SortWhitelist.validate(pageable, QUEUE_SORT_FIELDS)
        val requested = pageable.sort.toList()

        val spec = Specification<Ticket> { root, query, cb ->
            val predicates = mutableListOf<Predicate>(
                cb.equal(root.get<User>("assignee").get<UUID>("id"), current.id),
            )
            if (status != null) {
                predicates += cb.equal(root.get<TicketStatus>("status"), status)
            } else {
                predicates += root.get<TicketStatus>("status").`in`(QUEUE_STATUSES)
            }
            if (query != null && query.resultType != Long::class.java) {
                query.orderBy(TicketOrdering.orders(requested, TicketOrdering.DEFAULT_TICKET, root, cb))
            }
            cb.and(*predicates.toTypedArray())
        }

        val unsorted = PageRequest.of(pageable.pageNumber, pageable.pageSize)
        return PageResponse.of(tickets.findAll(spec, unsorted).map { it.toSummary() })
    }
}
