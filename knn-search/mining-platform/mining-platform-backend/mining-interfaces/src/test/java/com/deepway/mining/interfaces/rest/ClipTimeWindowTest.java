package com.deepway.mining.interfaces.rest;

import com.deepway.mining.domain.MiningDomain.DomainException;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class ClipTimeWindowTest {

    @Test
    void bareDateExpandsToWholeDay() {
        assertThat(ClipTimeWindow.window("2026-08-08", "2026-08-08"))
                .containsExactly("2026-08-08 00:00:00.000", "2026-08-08 23:59:59.999");
    }

    @Test
    void missingUpperBoundStaysOpenEnded() {
        assertThat(ClipTimeWindow.window("2026-08-08T12:00:00", null))
                .containsExactly("2026-08-08 12:00:00.000", null);
    }

    @Test
    void offsetAndZAreStrippedWithoutConversion() {
        assertThat(ClipTimeWindow.window("2026-08-08T12:19:03.967Z", "2026-08-08T13:00:00+08:00"))
                .containsExactly("2026-08-08 12:19:03.967", "2026-08-08 13:00:00.000");
        assertThat(ClipTimeWindow.window("2026-08-08T12:19:03-05:00", null))
                .containsExactly("2026-08-08 12:19:03.000", null);
    }

    @Test
    void invertedWindowSwapsRawInputsBeforeExpanding() {
        assertThat(ClipTimeWindow.window("2026-08-09", "2026-08-01"))
                .containsExactly("2026-08-01 00:00:00.000", "2026-08-09 23:59:59.999");
        assertThat(ClipTimeWindow.window("2026-08-08T10:00:00", "2026-08-08T09:30:00"))
                .containsExactly("2026-08-08 09:30:00.000", "2026-08-08 10:00:00.000");
    }

    @Test
    void rejectsNonIsoTimeText() {
        assertThatThrownBy(() -> ClipTimeWindow.window("8月8号", null))
                .isInstanceOf(DomainException.class)
                .hasMessageContaining("时间格式");
        assertThatThrownBy(() -> ClipTimeWindow.window("2026-08-08", "2026-13-45"))
                .isInstanceOf(DomainException.class)
                .hasMessageContaining("时间格式");
    }
}
