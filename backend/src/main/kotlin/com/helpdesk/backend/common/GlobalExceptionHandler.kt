package com.helpdesk.backend.common

import com.fasterxml.jackson.databind.exc.InvalidFormatException
import jakarta.servlet.http.HttpServletRequest
import org.slf4j.LoggerFactory
import org.springframework.dao.CannotAcquireLockException
import org.springframework.dao.DataAccessResourceFailureException
import org.springframework.dao.QueryTimeoutException
import org.springframework.http.ResponseEntity
import org.springframework.http.converter.HttpMessageNotReadableException
import org.springframework.jdbc.CannotGetJdbcConnectionException
import org.springframework.orm.ObjectOptimisticLockingFailureException
import org.springframework.transaction.CannotCreateTransactionException
import org.springframework.transaction.TransactionTimedOutException
import org.springframework.web.bind.MethodArgumentNotValidException
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.RestControllerAdvice
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException
import org.springframework.web.servlet.resource.NoResourceFoundException
import java.time.Instant

@RestControllerAdvice
class GlobalExceptionHandler {

    private val log = LoggerFactory.getLogger(javaClass)

    // ---- валидация ----

    @ExceptionHandler(MethodArgumentNotValidException::class)
    fun validation(ex: MethodArgumentNotValidException, req: HttpServletRequest): ResponseEntity<ApiError> =
        build(422, "VALIDATION_FAILED", "Некорректные данные", req,
            ex.bindingResult.fieldErrors.map { FieldViolation(it.field, it.defaultMessage ?: "invalid") })

    @ExceptionHandler(ValidationFailedException::class)
    fun validationFailed(ex: ValidationFailedException, req: HttpServletRequest): ResponseEntity<ApiError> =
        build(422, "VALIDATION_FAILED", ex.message ?: "Некорректные данные", req, ex.fieldErrors)

    @ExceptionHandler(MethodArgumentTypeMismatchException::class)
    fun badParam(ex: MethodArgumentTypeMismatchException, req: HttpServletRequest): ResponseEntity<ApiError> =
        build(422, "VALIDATION_FAILED", "Некорректное значение параметра ${ex.name}", req,
            listOf(FieldViolation(ex.name, "invalid value")))

    @ExceptionHandler(HttpMessageNotReadableException::class)
    fun malformed(ex: HttpMessageNotReadableException, req: HttpServletRequest): ResponseEntity<ApiError> {
        val cause = ex.cause
        if (cause is InvalidFormatException && cause.targetType.isEnum) {
            val field = cause.path.joinToString(".") { it.fieldName ?: "?" }
            return build(422, "VALIDATION_FAILED", "Недопустимое значение поля $field", req,
                listOf(FieldViolation(field, "invalid value")))
        }
        return build(400, "MALFORMED_REQUEST", "Некорректный JSON или неизвестное поле", req)
    }

    // ---- бизнес-ошибки ----

    @ExceptionHandler(BadRequestException::class)
    fun badRequest(ex: BadRequestException, req: HttpServletRequest): ResponseEntity<ApiError> =
        build(400, ex.code, ex.message ?: "Некорректный запрос", req)

    @ExceptionHandler(UnprocessableException::class)
    fun unprocessable(ex: UnprocessableException, req: HttpServletRequest): ResponseEntity<ApiError> =
        build(422, ex.code, ex.message ?: "Ошибка валидации", req)

    @ExceptionHandler(UnauthorizedException::class)
    fun unauthorized(ex: UnauthorizedException, req: HttpServletRequest): ResponseEntity<ApiError> =
        build(401, "UNAUTHORIZED", ex.message ?: "Требуется аутентификация", req)

    @ExceptionHandler(ForbiddenException::class)
    fun forbidden(ex: ForbiddenException, req: HttpServletRequest): ResponseEntity<ApiError> =
        build(403, ex.code, ex.message ?: "Доступ запрещён", req)

    @ExceptionHandler(NotFoundException::class)
    fun notFound(ex: NotFoundException, req: HttpServletRequest): ResponseEntity<ApiError> =
        build(404, "NOT_FOUND", ex.message ?: "Не найдено", req)

    @ExceptionHandler(NoResourceFoundException::class)
    fun noResource(ex: NoResourceFoundException, req: HttpServletRequest): ResponseEntity<ApiError> =
        build(404, "NOT_FOUND", "Маршрут не найден", req)

    @ExceptionHandler(ConflictException::class)
    fun conflict(ex: ConflictException, req: HttpServletRequest): ResponseEntity<ApiError> =
        build(409, ex.code, ex.message ?: "Конфликт", req)

    @ExceptionHandler(ObjectOptimisticLockingFailureException::class)
    fun optimistic(ex: Exception, req: HttpServletRequest): ResponseEntity<ApiError> =
        build(409, "VERSION_CONFLICT", "Заявка изменена, обновите данные", req)

    // ---- недоступность БД: единый 503 ----

    @ExceptionHandler(
        DataAccessResourceFailureException::class,
        CannotGetJdbcConnectionException::class,
        QueryTimeoutException::class,
        CannotCreateTransactionException::class,
        TransactionTimedOutException::class,
        CannotAcquireLockException::class,
    )
    fun dependencyUnavailable(ex: Exception, req: HttpServletRequest): ResponseEntity<ApiError> {
        log.warn("Database unavailable on ${req.requestURI}: ${ex.javaClass.simpleName}: ${ex.message}")
        return build(503, "SERVICE_UNAVAILABLE", "Сервис временно недоступен, повторите позже", req)
    }

    @ExceptionHandler(Exception::class)
    fun unexpected(ex: Exception, req: HttpServletRequest): ResponseEntity<ApiError> {
        log.error("Unexpected error on ${req.requestURI}", ex)
        return build(500, "INTERNAL_ERROR", "Внутренняя ошибка сервера", req)
    }

    private fun build(
        status: Int,
        code: String,
        message: String,
        req: HttpServletRequest,
        fields: List<FieldViolation>? = null,
    ): ResponseEntity<ApiError> =
        ResponseEntity.status(status).body(
            ApiError(Instant.now(), status, code, message, req.requestURI, fields))
}