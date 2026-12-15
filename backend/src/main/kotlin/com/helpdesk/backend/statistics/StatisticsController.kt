package com.helpdesk.backend.statistics
import io.micrometer.core.instrument.Statistic
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController

@RestController
@RequestMapping("/api/v1/statistics")

class StatisticsController(private val statistic: StatisticsService) {

    @GetMapping("/overview")
    fun overview(): StatisticsOverview = statistic.overview()
}
