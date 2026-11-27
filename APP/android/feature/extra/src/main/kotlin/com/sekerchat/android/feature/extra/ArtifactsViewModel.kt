package com.sekerchat.android.feature.extra

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.network.apiCall
import okhttp3.ResponseBody.Companion.toResponseBody
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.io.File

/** A finished download plus the MIME type needed to hand it to the system viewer. */
data class DownloadedArtifact(val file: File, val mimeType: String)

data class ArtifactsUiState(
    val loading: Boolean = true,
    val refreshing: Boolean = false,
    val adding: Boolean = false,
    val error: String? = null,
    val notice: String? = null,
    val artifacts: List<ExtraArtifact> = emptyList(),
    /** The artifact currently downloading; also gates double taps. */
    val busyArtifactId: String? = null,
    val detail: ExtraArtifact? = null,
    val detailLoading: Boolean = false,
    /** Consumed by the screen once the file is opened externally. */
    val pendingOpen: DownloadedArtifact? = null,
)

/** 群产物 / 文件库：browse the channel's artifacts, download them, open them with a system app. */
class ArtifactsViewModel(
    private val container: AppContainer,
    private val groupId: String,
) : ViewModel() {

    private val api = container.client.service(ExtraArtifactsApi::class.java)

    private val _state = MutableStateFlow(ArtifactsUiState())
    val state: StateFlow<ArtifactsUiState> = _state.asStateFlow()

    val groupName: StateFlow<String?> = container.groups.observeGroup(groupId)
        .map { group -> group?.name?.takeIf { it.isNotBlank() } }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), null)

    init {
        load(initial = true)
    }

    fun refresh() = load(initial = false)

    private fun load(initial: Boolean) {
        viewModelScope.launch {
            _state.value = _state.value.copy(
                loading = initial,
                refreshing = !initial,
                error = null,
                notice = null,
            )
            runCatching { fetchArtifacts() }
                .onSuccess { artifacts ->
                    _state.value = _state.value.copy(
                        loading = false,
                        refreshing = false,
                        artifacts = artifacts,
                    )
                }
                .onFailure { error ->
                    _state.value = _state.value.copy(
                        loading = false,
                        refreshing = false,
                        error = error.message ?: "加载群产物失败，请重试。",
                    )
                }
        }
    }

    private suspend fun fetchArtifacts(): List<ExtraArtifact> {
        val body = container.remoteCache.loadRaw("artifacts:$groupId") {
            apiCall { api.listArtifacts(groupId) }.string()
        }.value.toResponseBody(null)
        val array = body.arrayOrNull() ?: throw IllegalStateException("群产物数据解析失败。")
        return parseArtifacts(array)
    }

    /** Tap on a row: download (or reuse the cached copy) and open it with a system viewer. */
    fun open(artifact: ExtraArtifact) = download(artifact, openAfterwards = true)

    /** Download without opening; the file lands in the app's downloads directory. */
    fun download(artifact: ExtraArtifact) = download(artifact, openAfterwards = false)

    private fun download(artifact: ExtraArtifact, openAfterwards: Boolean) {
        if (_state.value.busyArtifactId != null) return
        viewModelScope.launch {
            _state.value = _state.value.copy(
                busyArtifactId = artifact.id,
                error = null,
                notice = null,
            )
            runCatching { downloadArtifact(container, groupId, artifact) }
                .onSuccess { file ->
                    _state.value = if (openAfterwards) {
                        _state.value.copy(
                            busyArtifactId = null,
                            pendingOpen = DownloadedArtifact(file, artifact.mimeType),
                        )
                    } else {
                        _state.value.copy(
                            busyArtifactId = null,
                            notice = "已保存到本机下载目录：${artifact.originalName}",
                        )
                    }
                }
                .onFailure { error ->
                    _state.value = _state.value.copy(
                        busyArtifactId = null,
                        error = error.message ?: "下载失败，请重试。",
                    )
                }
        }
    }

    fun consumePendingOpen() {
        if (_state.value.pendingOpen != null) {
            _state.value = _state.value.copy(pendingOpen = null)
        }
    }

    /** Called when no installed app can view the downloaded file. */
    fun reportOpenFailure(name: String) {
        _state.value = _state.value.copy(
            error = "没有应用可以打开 $name，文件已保存到本机下载目录。",
        )
    }

    /** Loads `GET /api/groups/{groupId}/artifacts/{artifactId}` for the detail dialog. */
    fun openDetail(artifact: ExtraArtifact) {
        _state.value = _state.value.copy(detail = artifact, detailLoading = true, error = null)
        viewModelScope.launch {
            runCatching {
                val body = apiCall { api.getArtifact(groupId, artifact.id) }
                body.objectOrNull()?.let(ExtraArtifact::fromJson)
                    ?: throw IllegalStateException("产出详情解析失败。")
            }.onSuccess { fresh ->
                // The metadata route has no storage probe; keep the list's `fileExists` answer.
                _state.value = _state.value.copy(
                    detailLoading = false,
                    detail = fresh.copy(fileExists = artifact.fileExists),
                )
            }.onFailure { error ->
                _state.value = _state.value.copy(
                    detailLoading = false,
                    error = error.message ?: "加载产出详情失败。",
                )
            }
        }
    }

    fun dismissDetail() {
        _state.value = _state.value.copy(detail = null, detailLoading = false)
    }

    /**
     * POST /api/groups/{groupId}/artifacts/from-files/{fileId}
     *
     * Used when the channel workspace promotes a sent attachment into the artifact list; the
     * server rejects it unless the current work status enables packaging.
     */
    fun addFromFile(fileId: String) {
        if (fileId.isBlank() || _state.value.adding) return
        viewModelScope.launch {
            _state.value = _state.value.copy(adding = true, error = null, notice = null)
            runCatching {
                apiCall { api.addFromFile(groupId, fileId) }
                fetchArtifacts()
            }.onSuccess { artifacts ->
                _state.value = _state.value.copy(
                    adding = false,
                    loading = false,
                    artifacts = artifacts,
                    notice = "已添加为群产物。",
                )
            }.onFailure { error ->
                _state.value = _state.value.copy(
                    adding = false,
                    error = error.message ?: "添加群产物失败。",
                )
            }
        }
    }
}

fun artifactsViewModelFactory(
    container: AppContainer,
    groupId: String,
): androidx.lifecycle.ViewModelProvider.Factory =
    object : androidx.lifecycle.ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T =
            ArtifactsViewModel(container, groupId) as T
    }
