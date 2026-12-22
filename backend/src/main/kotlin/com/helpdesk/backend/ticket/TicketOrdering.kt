package com.helpdesk.backend.ticket

import jakarta.persistence.criteria.CriteriaBuilder
import jakarta.persistence.criteria.Expression
import jakarta.persistence.criteria.Root
import jakarta.persistence.criteria.Order as CriteriaOrder
import org.springframework.data.domain.Sort

/**
 * Порядок сортировки заявок.
 *
 * Поле priority заменяется рангом (CRITICAL = 4, HIGH = 3, MEDIUM = 2, LOW = 1), поэтому
 * sort=priority,desc даёт CRITICAL → HIGH → MEDIUM → LOW, а не строковый порядок.
 * Остальные поля сортируются по колонке, имена проверяются белым списком до вызова.
 */
object TicketOrdering {

    /** Порядок по умолчанию для /tickets: новые сверху. */
    val DEFAULT_TICKET: List<Sort.Order> = listOf(Sort.Order.desc("createdAt"))

    /** Порядок по умолчанию для очереди: критичные сверху, затем более старые. */
    val DEFAULT_QUEUE: List<Sort.Order> = listOf(Sort.Order.desc("priority"), Sort.Order.asc("createdAt"))

    fun orders(
        requested: List<Sort.Order>,
        fallback: List<Sort.Order>,
        root: Root<Ticket>,
        cb: CriteriaBuilder,
    ): List<CriteriaOrder> {
        val effective = requested.ifEmpty { fallback }
        return effective.map { order ->
            val expression: Expression<*> =
                if (order.property == "priority") priorityRank(root, cb)
                else root.get<Any>(order.property)
            if (order.isAscending) cb.asc(expression) else cb.desc(expression)
        }
    }

    fun priorityRank(root: Root<Ticket>, cb: CriteriaBuilder): Expression<Int> {
        val priority = root.get<Priority>("priority")
        return cb.selectCase<Int>()
            .`when`(cb.equal(priority, Priority.CRITICAL), 4)
            .`when`(cb.equal(priority, Priority.HIGH), 3)
            .`when`(cb.equal(priority, Priority.MEDIUM), 2)
            .otherwise(1)
    }
}
