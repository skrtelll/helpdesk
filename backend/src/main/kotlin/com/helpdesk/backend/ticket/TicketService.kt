package com.helpdesk.backend.ticket

import com.helpdesk.backend.category.Category
import com.helpdesk.backend.category.CategoryRepository
import com.helpdesk.backend.common.ConflictException
import com.helpdesk.backend.common.FieldViolation
import com.helpdesk.backend.common.ForbiddenException
import com.helpdesk.backend.common.NotFoundException
import com.helpdesk.backend.common.PageResponse
import com.helpdesk.backend.common.SortWhitelist
import com.helpdesk.backend.common.UnprocessableException
import com.helpdesk.backend.common.ValidationFailedException
import com.helpdesk.backend.history.HistoryResponse
import com.helpdesk.backend.history.TicketEventType
import com.helpdesk.backend.history.TicketHistoryRecorder
import com.helpdesk.backend.history.TicketHistoryRepository
import com.helpdesk.backend.history.toResponse as toHistoryResponse
import com.helpdesk.backend.user.Role
import com.helpdesk.backend.user.User
import com.helpdesk.backend.user.UserRepository
import jakarta.persistence.criteria.Predicate
import org.springframework.data.domain.PageRequest
import org.springframework.data.domain.Pageable
import org.springframework.data.jpa.domain.Specification
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import java.time.Instant
import java.util.UUID

private val TICKET_SORT_FIELDS = setOf("createdAt", "updatedAt", "priority", "status", "number", "title")

@Service
@Transactional(readOnly = true)
class TicketService(
    private val tickets: TicketRepository,
    private val categories: CategoryRepository,
    private val users: UserRepository,
    private val historyRepo: TicketHistoryRepository,
    private val audit: TicketHistoryRecorder,
) {

    // ---- создание и чтение ----

    @Transactional
    fun create(author: User, req: CreateTicketRequest): TicketResponse {
        val other = categories.findByCode("OTHER")
            ?: throw IllegalStateException("Категория OTHER не найдена: проверьте V2__seed_data.sql")
        val ticket = Ticket().apply {
            this.author = author
            this.category = other
            this.title = req.title
            this.description = req.description
        }
        tickets.saveAndFlush(ticket)
        audit.record(ticket, author, TicketEventType.TICKET_CREATED)
        return ticket.toResponse()
    }

    fun get(current: User, id: UUID): TicketResponse = loadVisible(current, id).toResponse()

    fun list(
        current: User,
        status: TicketStatus?,
        priority: Priority?,
        category: String?,
        assigneeId: UUID?,
        search: String?,
        pageable: Pageable,
    ): PageResponse<TicketSummary> {
        SortWhitelist.validate(pageable, TICKET_SORT_FIELDS)
        if (assigneeId != null && !current.role.isStaff()) {
            throw ValidationFailedException(
                listOf(FieldViolation("assigneeId", "доступен только сотрудникам")),
            )
        }
        val requested = pageable.sort.toList()
        val filter = buildSpec(current, status, priority, category, assigneeId, search)
        // Порядок задаётся в спецификации: priority сортируется рангом, а не строкой
        val spec = Specification<Ticket> { root, query, cb ->
            if (query != null && query.resultType != Long::class.java) {
                query.orderBy(TicketOrdering.orders(requested, TicketOrdering.DEFAULT_TICKET, root, cb))
            }
            filter.toPredicate(root, query, cb)
        }
        val unsorted = PageRequest.of(pageable.pageNumber, pageable.pageSize)
        return PageResponse.of(tickets.findAll(spec, unsorted).map { it.toSummary() })
    }

    /**
     * История заявки. Фильтр видимости применяется в самом запросе: пользователь не получает
     * COMMENT_ADDED по внутренним комментариям ни при каком порядке записей.
     */
    fun history(current: User, id: UUID): List<HistoryResponse> {
        val ticket = loadVisible(current, id)
        return historyRepo.findVisibleHistory(ticket.id!!, current.role.isStaff())
            .map { it.toHistoryResponse() }
    }

    // ---- take / assign / переходы ----

    @Transactional
    fun take(current: User, id: UUID, version: Long): TicketResponse {
        requireStaff(current)
        val updated = tickets.takeIfUnassigned(
            id = id,
            assignee = current,
            expected = TicketStatus.NEW,
            inProgress = TicketStatus.IN_PROGRESS,
            version = version,
            now = dbNow(),
        )
        val ticket = loadOrNotFound(id)
        if (updated == 0) {
            // Сначала состояние заявки (кто взял и в каком статусе), потом версия.
            // Иначе проигравший гонку получает VERSION_CONFLICT вместо ALREADY_ASSIGNED.
            when {
                ticket.assignee != null ->
                    throw ConflictException("ALREADY_ASSIGNED", "Заявка уже взята другим сотрудником")
                ticket.status != TicketStatus.NEW ->
                    throw ConflictException("INVALID_STATUS_TRANSITION", "Заявку нельзя взять в статусе ${ticket.status}")
                else ->
                    throw ConflictException("VERSION_CONFLICT", "Заявка изменена, обновите данные")
            }
        }
        audit.record(ticket, current, TicketEventType.ASSIGNEE_CHANGED, "assignee", null, current.id.toString())
        audit.record(ticket, current, TicketEventType.STATUS_CHANGED, "status", "NEW", "IN_PROGRESS")
        return ticket.toResponse()
    }

    @Transactional
    fun assign(current: User, id: UUID, req: AssignRequest): TicketResponse {
        requireAdmin(current)
        val ticket = loadForUpdate(id)
        ensureNotTerminal(ticket)
        checkVersion(ticket, req.version!!)

        val assignee = users.findById(req.assigneeId!!)
            .orElseThrow { NotFoundException("Исполнитель не найден") }
        if (!assignee.role.isStaff() || !assignee.enabled) {
            throw UnprocessableException("INVALID_ASSIGNEE", "Исполнитель должен быть SUPPORT или ADMIN и быть активным")
        }

        val oldAssigneeId = ticket.assignee?.id?.toString()
        val fromStatus = ticket.status
        ticket.assignTo(assignee)
        if (fromStatus == TicketStatus.NEW) ticket.transition(TicketAction.ASSIGN, dbNow())
        tickets.saveAndFlush(ticket)

        audit.record(ticket, current, TicketEventType.ASSIGNEE_CHANGED, "assignee", oldAssigneeId, assignee.id.toString())
        if (ticket.status != fromStatus) {
            audit.record(ticket, current, TicketEventType.STATUS_CHANGED, "status", fromStatus.name, ticket.status.name)
        }
        return ticket.toResponse()
    }

    @Transactional
    fun changeStatus(current: User, id: UUID, req: ChangeStatusRequest): TicketResponse {
        requireStaff(current)
        val ticket = loadForUpdate(id)
        val target = req.status!!
        // SUPPORT не закрывает и не отменяет заявки (раздел 3.4)
        if (current.role == Role.SUPPORT && target.isTerminal()) {
            throw ForbiddenException("FORBIDDEN", "Закрывать и отменять заявки может автор или ADMIN")
        }
        ensureNotTerminal(ticket)
        checkVersion(ticket, req.version!!)
        // Закрытие и отмена через PATCH не допускаются: только POST /close и POST /cancel
        val action = TicketStateMachine.actionFor(ticket.status, target)
            ?: throw ConflictException("INVALID_STATUS_TRANSITION", "Переход ${ticket.status} → $target недопустим")
        return applyTransition(current, ticket, action)
    }

    @Transactional
    fun cancel(current: User, id: UUID, version: Long): TicketResponse {
        val ticket = loadVisibleForUpdate(current, id)
        requireAuthorOrAdmin(current, ticket)
        ensureNotTerminal(ticket)
        checkVersion(ticket, version)
        if (ticket.assignee != null) {
            throw ConflictException("INVALID_STATUS_TRANSITION", "Заявка с исполнителем не может быть отменена")
        }
        return applyTransition(current, ticket, TicketAction.CANCEL)
    }

    @Transactional
    fun close(current: User, id: UUID, version: Long): TicketResponse {
        val ticket = loadVisibleForUpdate(current, id)
        requireAuthorOrAdmin(current, ticket)
        ensureNotTerminal(ticket)
        checkVersion(ticket, version)
        return applyTransition(current, ticket, TicketAction.CLOSE)
    }

    @Transactional
    fun resumeAfterUserReply(author: User, ticket: Ticket) {
        if (ticket.status == TicketStatus.WAITING_FOR_USER) {
            applyTransition(author, ticket, TicketAction.RESUME)
        }
    }

    // ---- приоритет и категория ----

    @Transactional
    fun changePriority(current: User, id: UUID, req: ChangePriorityRequest): TicketResponse {
        requireStaff(current)
        val ticket = loadForUpdate(id)
        ensureNotTerminal(ticket)
        checkVersion(ticket, req.version!!)

        val old = ticket.priority
        val new = req.priority!!
        if (old == new) return ticket.toResponse()
        ticket.priority = new
        tickets.saveAndFlush(ticket)
        audit.record(ticket, current, TicketEventType.PRIORITY_CHANGED, "priority", old.name, new.name)
        return ticket.toResponse()
    }

    @Transactional
    fun changeCategory(current: User, id: UUID, req: ChangeCategoryRequest): TicketResponse {
        requireStaff(current)
        val ticket = loadForUpdate(id)
        ensureNotTerminal(ticket)
        checkVersion(ticket, req.version!!)

        val target = categories.findByCode(req.categoryCode!!)
            ?: throw NotFoundException("Категория не найдена")
        if (!target.active) throw UnprocessableException("CATEGORY_INACTIVE", "Категория неактивна")

        val old = ticket.category
        if (old.id == target.id) return ticket.toResponse()
        ticket.category = target
        tickets.saveAndFlush(ticket)
        audit.record(ticket, current, TicketEventType.CATEGORY_CHANGED, "category", old.code, target.code)
        return ticket.toResponse()
    }

    // ---- внутренние помощники ----

    /** Единая точка смены статуса: меняет заявку и пишет историю в той же транзакции. */
    private fun applyTransition(actor: User, ticket: Ticket, action: TicketAction): TicketResponse {
        val from = ticket.status
        val to = ticket.transition(action, dbNow())
        tickets.saveAndFlush(ticket)
        audit.record(ticket, actor, TicketEventType.STATUS_CHANGED, "status", from.name, to.name)
        eventFor(action)?.let { audit.record(ticket, actor, it, "status", from.name, to.name) }
        return ticket.toResponse()
    }

    private fun eventFor(action: TicketAction): TicketEventType? = when (action) {
        TicketAction.RESOLVE -> TicketEventType.TICKET_RESOLVED
        TicketAction.REOPEN -> TicketEventType.TICKET_REOPENED
        TicketAction.CLOSE -> TicketEventType.TICKET_CLOSED
        TicketAction.CANCEL -> TicketEventType.TICKET_CANCELLED
        else -> null
    }

    private fun checkVersion(ticket: Ticket, expected: Long) {
        if (ticket.version != expected) {
            throw ConflictException("VERSION_CONFLICT", "Заявка изменена, обновите данные")
        }
    }

    private fun ensureNotTerminal(ticket: Ticket) {
        if (ticket.status.isTerminal()) {
            throw ConflictException("TICKET_TERMINAL", "Заявка в терминальном статусе")
        }
    }

    private fun dbNow(): Instant = tickets.dbNow().toInstant()

    private fun requireStaff(user: User) {
        if (!user.role.isStaff()) throw ForbiddenException("FORBIDDEN", "Доступно только сотрудникам поддержки")
    }

    private fun requireAdmin(user: User) {
        if (user.role != Role.ADMIN) throw ForbiddenException("FORBIDDEN", "Доступно только администратору")
    }

    private fun requireAuthorOrAdmin(user: User, ticket: Ticket) {
        val allowed = user.role == Role.ADMIN || (user.role == Role.USER && ticket.author.id == user.id)
        if (!allowed) throw ForbiddenException("FORBIDDEN", "Действие доступно автору заявки или администратору")
    }

    private fun loadOrNotFound(id: UUID): Ticket =
        tickets.findById(id).orElseThrow { NotFoundException("Заявка не найдена") }

    /** Загрузка с блокировкой строки: для всех операций, которые меняют заявку. */
    private fun loadForUpdate(id: UUID): Ticket =
        tickets.findForUpdate(id) ?: throw NotFoundException("Заявка не найдена")

    private fun loadVisible(user: User, id: UUID): Ticket {
        val ticket = loadOrNotFound(id)
        if (!canSee(user, ticket)) throw NotFoundException("Заявка не найдена")
        return ticket
    }

    private fun loadVisibleForUpdate(user: User, id: UUID): Ticket {
        val ticket = loadForUpdate(id)
        if (!canSee(user, ticket)) throw NotFoundException("Заявка не найдена")
        return ticket
    }

    private fun buildSpec(
        current: User,
        status: TicketStatus?,
        priority: Priority?,
        category: String?,
        assigneeId: UUID?,
        search: String?,
    ): Specification<Ticket> = Specification { root, _, cb ->
        val predicates = mutableListOf<Predicate>()

        if (!current.role.isStaff()) {
            predicates += cb.equal(root.get<User>("author").get<UUID>("id"), current.id)
        }
        status?.let { predicates += cb.equal(root.get<TicketStatus>("status"), it) }
        priority?.let { predicates += cb.equal(root.get<Priority>("priority"), it) }
        category?.let { predicates += cb.equal(root.get<Category>("category").get<String>("code"), it) }
        assigneeId?.let { predicates += cb.equal(root.get<User>("assignee").get<UUID>("id"), it) }
        search?.trim()?.takeIf { it.isNotEmpty() }?.let {
            val pattern = "%${it.lowercase()}%"
            predicates += cb.or(
                cb.like(cb.lower(root.get<String>("number")), pattern),
                cb.like(cb.lower(root.get<String>("title")), pattern),
            )
        }

        cb.and(*predicates.toTypedArray())
    }
}
