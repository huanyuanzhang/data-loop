package com.deepway.mining.infrastructure.persistence;

import com.deepway.mining.domain.MiningDomain.SearchHistoryRecord;
import com.deepway.mining.infrastructure.persistence.MiningRows.SearchHistoryRow;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

/**
 * 历史落库的用户维度兜底：列是 NOT NULL DEFAULT 'anonymous'，显式传 NULL 会绕开默认值直接报错，
 * 因此仓储写入前必须把空白 userId 归一为 anonymous（检索本身不能因记历史失败而受影响）。
 */
class MyBatisMetadataRepositoryHistoryTest {

    private MiningSqlMapper mapper;
    private MyBatisMetadataRepository repo;

    @BeforeEach
    void setUp() {
        mapper = mock(MiningSqlMapper.class);
        repo = new MyBatisMetadataRepository(mapper);
    }

    private static SearchHistoryRecord history(String userId) {
        return new SearchHistoryRecord(null, userId, "TEXT_TO_IMAGE", "front-wide-qwen", "",
                "{}", "雨夜施工", "", "{}", 1, 12L, "{}", null);
    }

    @Test
    void nullUserIdPersistsAsAnonymous() {
        repo.insertHistory(history(null));
        ArgumentCaptor<SearchHistoryRow> captor = ArgumentCaptor.forClass(SearchHistoryRow.class);
        verify(mapper).insertHistory(captor.capture());
        assertThat(captor.getValue().userId).isEqualTo("anonymous");
    }

    @Test
    void blankUserIdPersistsAsAnonymous() {
        repo.insertHistory(history("   "));
        ArgumentCaptor<SearchHistoryRow> captor = ArgumentCaptor.forClass(SearchHistoryRow.class);
        verify(mapper).insertHistory(captor.capture());
        assertThat(captor.getValue().userId).isEqualTo("anonymous");
    }

    @Test
    void authenticatedUserIdPersistedAsIs() {
        repo.insertHistory(history("1001"));
        ArgumentCaptor<SearchHistoryRow> captor = ArgumentCaptor.forClass(SearchHistoryRow.class);
        verify(mapper).insertHistory(captor.capture());
        assertThat(captor.getValue().userId).isEqualTo("1001");
    }
}
