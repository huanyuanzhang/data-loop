package com.deepway.mining.interfaces.rest;

import com.deepway.mining.application.SearchApplicationService;
import com.deepway.mining.application.SearchApplicationService.ClipSearchRequest;
import com.deepway.mining.application.SearchApplicationService.CompareRequest;
import com.deepway.mining.application.SearchApplicationService.ImageSearchRequest;
import com.deepway.mining.application.SearchApplicationService.TextSearchRequest;
import com.deepway.mining.domain.MiningDomain.DomainException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.web.MockMultipartFile;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class SearchControllerTest {

    private SearchApplicationService search;
    private SearchController controller;

    @BeforeEach
    void setUp() {
        search = mock(SearchApplicationService.class);
        controller = new SearchController(search, new ObjectMapper().findAndRegisterModules());
    }

    @Test
    void historyIsScopedToTokenInjectedUser() {
        controller.history("1001", 1, 20);
        verify(search).listHistory(1, 20, "1001");
    }

    @Test
    void historyWithoutIdentityKeepsLocalDebugViewAll() {
        controller.history(null, 1, 20);
        verify(search).listHistory(1, 20, null);
    }

    @Test
    void historyRejectsOverlongIdentityBeforeQuerying() {
        assertThatThrownBy(() -> controller.history("u".repeat(65), 1, 20))
                .isInstanceOf(DomainException.class)
                .hasMessageContaining("64 字符");
    }

    @Test
    void textSearchCarriesAuthenticatedUser() {
        TextSearchRequest request = new TextSearchRequest("i", null, null, "雨夜", null, null, 10);
        controller.searchByText("1001", request);
        verify(search).searchByText(request, "1001");
    }

    @Test
    void imageSearchCarriesAuthenticatedUser() {
        ImageSearchRequest request = new ImageSearchRequest("i", null, "http://x/a.jpg", null, null, null, null, 10);
        controller.searchByImage("1001", request);
        verify(search).searchByImage(request, "1001");
    }

    @Test
    void clipHeaderIdentityWinsOverBodySelfDeclaration() {
        controller.searchClips("1001", clipRequest("mallory"));

        ArgumentCaptor<ClipSearchRequest> captor = ArgumentCaptor.forClass(ClipSearchRequest.class);
        verify(search).searchClips(captor.capture());
        assertThat(captor.getValue().userId()).isEqualTo("1001");
    }

    @Test
    void clipFallsBackToBodyIdentityWhenUnauthenticated() {
        controller.searchClips(null, clipRequest("wyang"));

        ArgumentCaptor<ClipSearchRequest> captor = ArgumentCaptor.forClass(ClipSearchRequest.class);
        verify(search).searchClips(captor.capture());
        assertThat(captor.getValue().userId()).isEqualTo("wyang");
    }

    @Test
    void clipRejectsOverlongIdentityFromEitherSide() {
        assertThatThrownBy(() -> controller.searchClips("u".repeat(65), clipRequest(null)))
                .isInstanceOf(DomainException.class)
                .hasMessageContaining("64 字符");
        assertThatThrownBy(() -> controller.searchClips(null, clipRequest("u".repeat(65))))
                .isInstanceOf(DomainException.class)
                .hasMessageContaining("64 字符");
    }

    @Test
    void uploadedImageSearchCarriesAuthenticatedUser() {
        MockMultipartFile file = new MockMultipartFile("file", "a.jpg", "image/jpeg", new byte[]{1, 2});
        when(search.searchByImage(any(ImageSearchRequest.class), any())).thenReturn(null);

        controller.searchByUploadedImage("1001", "idx", file, null, null, null, null);

        ArgumentCaptor<ImageSearchRequest> captor = ArgumentCaptor.forClass(ImageSearchRequest.class);
        verify(search).searchByImage(captor.capture(), eq("1001"));
        assertThat(captor.getValue().indexCode()).isEqualTo("idx");
        assertThat(captor.getValue().imageBase64()).startsWith("data:image/jpeg;base64,");
    }

    @Test
    void uploadedImageSearchOmittingIndexCodeReliesOnServerDefault() {
        MockMultipartFile file = new MockMultipartFile("file", "a.jpg", "image/jpeg", new byte[]{1});
        when(search.searchByImage(any(ImageSearchRequest.class), any())).thenReturn(null);

        controller.searchByUploadedImage("1001", null, file, null, null, null, null);

        ArgumentCaptor<ImageSearchRequest> captor = ArgumentCaptor.forClass(ImageSearchRequest.class);
        verify(search).searchByImage(captor.capture(), eq("1001"));
        assertThat(captor.getValue().indexCode()).isNull();
    }

    @Test
    void compareCarriesAuthenticatedUser() {
        CompareRequest request = new CompareRequest("TEXT_TO_IMAGE", "锥桶", null, null, null, null, 10, List.of());
        controller.compare("1001", request);
        verify(search).compare(request, "1001");
    }

    private static ClipSearchRequest clipRequest(String bodyUserId) {
        return new ClipSearchRequest(null, null, null, null, "左前加塞", null, null, 10, bodyUserId);
    }
}
