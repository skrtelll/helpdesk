package com.helpdesk.backend.unit

import com.helpdesk.backend.admin.AdminUserService
import com.helpdesk.backend.common.ConflictException
import com.helpdesk.backend.security.RefreshTokenRepository
import com.helpdesk.backend.user.Role
import com.helpdesk.backend.user.User
import com.helpdesk.backend.user.UserRepository
import org.assertj.core.api.Assertions.assertThat
import org.assertj.core.api.Assertions.catchThrowable
import org.junit.jupiter.api.Test
import org.mockito.Mockito.mock
import org.mockito.Mockito.`when`
import java.time.Instant
import java.util.Optional
import java.util.UUID

class AdminUserServiceTest {

    private val users: UserRepository = mock(UserRepository::class.java)
    private val refreshTokens: RefreshTokenRepository = mock(RefreshTokenRepository::class.java)
    private val service = AdminUserService(users, refreshTokens)

    private fun admin(): User = User().apply {
        id = UUID.randomUUID()
        email = "admin-$id@test.local"
        passwordHash = "hash"
        displayName = "Admin"
        role = Role.ADMIN
        enabled = true
        // В БД эти поля ставит база; в юнит-тесте задаём вручную, иначе toResponse() упадёт на !!
        createdAt = Instant.parse("2026-12-01T00:00:00Z")
        updatedAt = Instant.parse("2026-12-01T00:00:00Z")
    }

    @Test
    fun lastActiveAdminCannotBeDemoted() {
        val target = admin()
        `when`(users.findById(target.id!!)).thenReturn(Optional.of(target))
        `when`(users.lockActiveByRole(Role.ADMIN)).thenReturn(listOf(target))

        val ex = catchThrowable { service.changeRole(target.id!!, Role.USER) }

        assertThat(ex).isInstanceOf(ConflictException::class.java)
        assertThat((ex as ConflictException).code).isEqualTo("LAST_ADMIN")
        assertThat(target.role).isEqualTo(Role.ADMIN)
    }

    @Test
    fun adminCanBeDemotedWhenAnotherActiveAdminExists() {
        val target = admin()
        val other = admin()
        `when`(users.findById(target.id!!)).thenReturn(Optional.of(target))
        `when`(users.lockActiveByRole(Role.ADMIN)).thenReturn(listOf(target, other))

        val result = service.changeRole(target.id!!, Role.USER)

        assertThat(result.role).isEqualTo(Role.USER)
        assertThat(target.role).isEqualTo(Role.USER)
    }
}