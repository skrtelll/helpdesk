package com.helpdesk.backend.support

import com.helpdesk.backend.category.Category
import com.helpdesk.backend.common.PageResponse
import com.helpdesk.backend.common.SortWhitelist
import com.helpdesk.backend.ticket.Priority
import com.helpdesk.backend.ticket.Ticket
import com.helpdesk.backend.ticket.TicketRepository
import com.helpdesk.backend.ticket.TicketStatus
import com.helpdesk.backend.ticket.TicketSummary
import com.helpdesk.backend.ticket.toSummary
import com.helpdesk.backend.user.User
import jakarta.persistence.criteria.CriteriaBuilder
import jakarta.persistence.criteria.Expression
import jakarta.persistence.criteria.Predicate
import jakarta.persistence.criteria.Root
import jakarta.persistence.criteria.Order as CriteriaOrder
import org.springframework.data.domain.PageRequest
import org.springframework.data.domain.Pageable
import org.springframework.data.domain.Sort
import org.springframework.data.jpa.domain.Specification
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional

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

    /**
     * Очередь открытых заявок.
     *
     * Порядок строится из всех полей сортировки клиента. Поле priority заменяется рангом
     * (CRITICAL > HIGH > MEDIUM > LOW), поэтому sort=priority,desc даёт критичные заявки сверху,
     * а не строковый порядок. Без явной сортировки: приоритет по убыванию, затем более старые выше.
     */
    fun queue(
        category: String?,
        priority: Priority?,
        unassignedOnly: Boolean,
        pageable: Pageable,
    ): PageResponse<TicketSummary> {
        SortWhitelist.validate(pageable, QUEUE_SORT_FIELDS)
        val requested: List<Sort.Order> = pageable.sort.toList()

        val spec = Specification<Ticket> { root, query, cb ->
            val predicates = mutableListOf<Predicate>(root.get<TicketStatus>("status").`in`(QUEUE_STATUSES))
            category?.let { predicates += cb.equal(root.get<Category>("category").get<String>("code"), it) }
            priority?.let { predicates += cb.equal(root.get<Priority>("priority"), it) }
            if (unassignedOnly) predicates += cb.isNull(root.get<User>("assignee"))

            // Порядок задаём только для выборки строк. Для COUNT сортировка не нужна.
            if (query != null && query.resultType != Long::class.java) {
                query.orderBy(buildOrders(requested, root, cb))
            }
            cb.and(*predicates.toTypedArray())
        }

        // Сортировку передаём в спецификацию, а не в Pageable, иначе Spring заменит наш порядок
        val unsorted = PageRequest.of(pageable.pageNumber, pageable.pageSize)
        return PageResponse.of(tickets.findAll(spec, unsorted).map { it.toSummary() })
    }

    /** Заявки, назначенные текущему сотруднику. Без status — все открытые. */
    fun myTickets(current: User, status: TicketStatus?, pageable: Pageable): PageResponse<TicketSummary> {
        SortWhitelist.validate(pageable, QUEUE_SORT_FIELDS)
        val spec = Specification<Ticket> { root, _, cb ->
            val predicates = mutableListOf<Predicate>(
                cb.equal(root.get<User>("assignee").get<java.util.UUID>("id"), current.id),
            )
            if (status != null) {
                predicates += cb.equal(root.get<TicketStatus>("status"), status)
            } else {
                predicates += root.get<TicketStatus>("status").`in`(QUEUE_STATUSES)
            }
            cb.and(*predicates.toTypedArray())
        }
        return PageResponse.of(tickets.findAll(spec, pageable).map { it.toSummary() })
    }

    private fun buildOrders(
        requested: List<Sort.Order>,
        root: Root<Ticket>,
        cb: CriteriaBuilder,
    ): List<CriteriaOrder> {
        val effective = requested.ifEmpty {
            listOf(Sort.Order.desc("priority"), Sort.Order.asc("createdAt"))
        }
        return effective.map { order ->
            val expression: Expression<*> =
                if (order.property == "priority") priorityRank(root, cb)
                else root.get<Any>(order.property)
            if (order.isAscending) cb.asc(expression) else cb.desc(expression)
        }
    }

    private fun priorityRank(root: Root<Ticket>, cb: CriteriaBuilder): Expression<Int> {
        val priority = root.get<Priority>("priority")
        return cb.selectCase<Int>()
            .`when`(cb.equal(priority, Priority.CRITICAL), 4)
            .`when`(cb.equal(priority, Priority.HIGH), 3)
            .`when`(cb.equal(priority, Priority.MEDIUM), 2)
            .otherwise(1)
    }
}
