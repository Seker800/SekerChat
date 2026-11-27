package com.sekerchat.android.feature.auth

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.sekerchat.android.core.data.AppContainer
import com.sekerchat.android.core.ui.InlineNotice

@Composable
fun ServerSetupScreen(
    container: AppContainer,
    onReady: () -> Unit,
    initialServerUrl: String = "",
    viewModel: AuthViewModel = viewModel(factory = authViewModelFactory(container)),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()

    LaunchedEffect(state.serverReady) {
        if (state.serverReady) onReady()
    }

    Scaffold { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(horizontal = 24.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.Center,
        ) {
            Text("连接到你的服务器", style = MaterialTheme.typography.headlineSmall)
            Spacer(Modifier.height(8.dp))
            Text(
                "填写你平时用浏览器打开 SekerChat 的地址，例如 https://im.example.com。",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(24.dp))
            if (state.serverUrl.isBlank() && initialServerUrl.isNotBlank()) {
                LaunchedEffect(initialServerUrl) { viewModel.updateServer(initialServerUrl) }
            }
            OutlinedTextField(
                value = state.serverUrl,
                onValueChange = viewModel::updateServer,
                label = { Text("服务器地址") },
                singleLine = true,
                isError = state.error != null,
                keyboardOptions = KeyboardOptions(
                    keyboardType = KeyboardType.Uri,
                    imeAction = ImeAction.Done,
                ),
                modifier = Modifier.fillMaxWidth(),
            )
            if (state.error != null) InlineNotice(state.error.orEmpty(), isError = true)
            Spacer(Modifier.height(16.dp))
            Button(
                onClick = viewModel::confirmServer,
                enabled = !state.busy && state.serverUrl.isNotBlank(),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text(if (state.busy) "正在检查…" else "连接")
            }
        }
    }
}

@Composable
fun LoginScreen(
    container: AppContainer,
    viewModel: AuthViewModel = viewModel(factory = authViewModelFactory(container)),
) {
    val state by viewModel.state.collectAsStateWithLifecycle()
    var editingServer by remember { mutableStateOf(false) }

    Scaffold { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(horizontal = 24.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.Center,
        ) {
            Text("SekerChat", style = MaterialTheme.typography.headlineMedium)
            Spacer(Modifier.height(4.dp))
            Text(
                text = state.serverUrl,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(24.dp))

            OutlinedTextField(
                value = state.email,
                onValueChange = viewModel::updateEmail,
                label = { Text("邮箱") },
                singleLine = true,
                enabled = !state.codeRequested,
                keyboardOptions = KeyboardOptions(
                    keyboardType = KeyboardType.Email,
                    imeAction = ImeAction.Next,
                ),
                modifier = Modifier.fillMaxWidth(),
            )

            if (state.usePassword) {
                Spacer(Modifier.height(12.dp))
                OutlinedTextField(
                    value = state.password,
                    onValueChange = viewModel::updatePassword,
                    label = { Text("密码") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Password,
                        imeAction = ImeAction.Done,
                    ),
                    keyboardActions = KeyboardActions(onDone = { viewModel.loginWithPassword() }),
                    visualTransformation = PasswordVisualTransformation(),
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(16.dp))
                Button(
                    onClick = viewModel::loginWithPassword,
                    enabled = !state.busy && state.email.contains('@') && state.password.isNotEmpty(),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(if (state.busy) "正在登录…" else "登录")
                }
                TextButton(
                    onClick = { viewModel.setUsePassword(false) },
                    enabled = !state.busy,
                    modifier = Modifier.align(Alignment.End),
                ) {
                    Text("改用验证码登录")
                }
            } else if (!state.codeRequested) {
                Spacer(Modifier.height(16.dp))
                Button(
                    onClick = viewModel::requestCode,
                    enabled = !state.busy && state.email.contains('@'),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(if (state.busy) "正在发送…" else "发送验证码")
                }
                TextButton(
                    onClick = { viewModel.setUsePassword(true) },
                    enabled = !state.busy,
                    modifier = Modifier.align(Alignment.End),
                ) {
                    Text("改用密码登录")
                }
            } else {
                Spacer(Modifier.height(12.dp))
                OutlinedTextField(
                    value = state.code,
                    onValueChange = viewModel::updateCode,
                    label = { Text("验证码") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.NumberPassword,
                        imeAction = ImeAction.Done,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )
                if (state.debugCode != null) {
                    InlineNotice("开发环境验证码：${state.debugCode}")
                }
                Spacer(Modifier.height(16.dp))
                Button(
                    onClick = viewModel::verify,
                    enabled = !state.busy && state.code.isNotEmpty(),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(if (state.busy) "正在登录…" else "登录")
                }
                TextButton(
                    onClick = viewModel::requestCode,
                    enabled = !state.busy,
                    modifier = Modifier.align(Alignment.End),
                ) {
                    Text("没收到？重新发送")
                }
            }

            if (state.error != null) InlineNotice(state.error.orEmpty(), isError = true)

            Spacer(Modifier.height(8.dp))
            TextButton(onClick = { editingServer = !editingServer }) {
                Text(if (editingServer) "收起" else "换个服务器地址")
            }
            if (editingServer) {
                OutlinedTextField(
                    value = state.serverUrl,
                    onValueChange = viewModel::updateServer,
                    label = { Text("服务器地址") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Button(
                    onClick = viewModel::confirmServer,
                    enabled = !state.busy,
                    modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                ) {
                    Text("保存并检查")
                }
                if (state.serverReady) {
                    InlineNotice("已连接到 ${state.serverUrl}")
                }
            }
        }
    }
}

fun authViewModelFactory(container: AppContainer): androidx.lifecycle.ViewModelProvider.Factory =
    object : androidx.lifecycle.ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T {
            return AuthViewModel(container) as T
        }
    }
