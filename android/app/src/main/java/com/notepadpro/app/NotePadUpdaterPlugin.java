package com.notepadpro.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;

/*
 * Minimal self-update plugin for sideloaded APK installs.
 *
 * downloadAndInstall({url, sha256}) downloads a release APK from GitHub
 * into the app cache, verifies its SHA-256 when one is supplied, then
 * opens the Android package installer for it. Android does not allow a
 * normal app to install APKs silently, so the user still taps Install
 * once in the system installer — but there is no browser download, no
 * file-manager hunting, and no signing mismatch as long as every release
 * is signed with the repo's stable debug key (android/keystore).
 */
@CapacitorPlugin(name = "NotePadUpdater")
public class NotePadUpdaterPlugin extends Plugin {

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String urlString = call.getString("url");
        String expectedSha = call.getString("sha256", "");
        if (urlString == null || urlString.trim().isEmpty()) {
            call.reject("Missing APK download URL");
            return;
        }
        URL url;
        try {
            url = new URL(urlString.trim());
        } catch (Exception e) {
            call.reject("Invalid APK download URL");
            return;
        }
        if (!isAllowedApkUrl(url)) {
            call.reject("APK URL is not from a trusted GitHub release");
            return;
        }
        final String sha = expectedSha == null ? "" : expectedSha.trim().toLowerCase(Locale.ROOT);
        execute(() -> downloadInstallAndResolve(call, url, sha));
    }

    private boolean isAllowedApkUrl(URL url) {
        if (!"https".equalsIgnoreCase(url.getProtocol())) return false;
        String host = url.getHost() == null ? "" : url.getHost().toLowerCase(Locale.ROOT);
        String path = url.getPath() == null ? "" : url.getPath();
        boolean releasePage = host.equals("github.com") && path.contains("/releases/download/");
        boolean releaseAsset = host.endsWith(".githubusercontent.com");
        return releasePage || releaseAsset;
    }

    private void downloadInstallAndResolve(PluginCall call, URL url, String expectedSha) {
        HttpURLConnection connection = null;
        InputStream input = null;
        FileOutputStream output = null;
        File apkFile = null;
        try {
            File dir = new File(getContext().getCacheDir(), "updates");
            if (!dir.exists()) dir.mkdirs();
            apkFile = new File(dir, "NotePad-Pro-update.apk");

            connection = (HttpURLConnection) url.openConnection();
            connection.setInstanceFollowRedirects(true);
            connection.setRequestMethod("GET");
            connection.setRequestProperty("User-Agent", "NotePad-Pro-Updater");
            connection.setConnectTimeout(20000);
            connection.setReadTimeout(60000);
            connection.connect();

            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) {
                throw new IllegalStateException("Download failed with HTTP " + status);
            }

            long total = connection.getContentLengthLong();
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            input = connection.getInputStream();
            output = new FileOutputStream(apkFile);
            byte[] buffer = new byte[8192];
            long downloaded = 0;
            int lastPercent = -1;
            int read;
            while ((read = input.read(buffer)) != -1) {
                output.write(buffer, 0, read);
                digest.update(buffer, 0, read);
                downloaded += read;
                if (total > 0) {
                    int percent = (int) Math.min(100, (downloaded * 100L) / total);
                    if (percent != lastPercent) {
                        lastPercent = percent;
                        JSObject progress = new JSObject();
                        progress.put("percent", percent);
                        progress.put("downloaded", downloaded);
                        progress.put("total", total);
                        notifyListeners("downloadProgress", progress);
                    }
                }
            }
            output.flush();
            output.close();
            output = null;
            input.close();
            input = null;

            if (!expectedSha.isEmpty()) {
                String actualSha = toHex(digest.digest());
                if (!expectedSha.equals(actualSha)) {
                    apkFile.delete();
                    call.reject("APK checksum mismatch. Update cancelled for safety.");
                    return;
                }
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    && !getContext().getPackageManager().canRequestPackageInstalls()) {
                Intent settings = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName()));
                settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(settings);
                JSObject result = new JSObject();
                result.put("needsInstallPermission", true);
                call.resolve(result);
                return;
            }

            Uri uri = FileProvider.getUriForFile(
                    getContext(),
                    getContext().getPackageName() + ".fileprovider",
                    apkFile);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);

            JSObject result = new JSObject();
            result.put("installerLaunched", true);
            call.resolve(result);
        } catch (Exception e) {
            if (apkFile != null && apkFile.exists()) apkFile.delete();
            call.reject("Update download failed: " + e.getMessage(), e);
        } finally {
            try {
                if (output != null) output.close();
            } catch (Exception ignored) {
            }
            try {
                if (input != null) input.close();
            } catch (Exception ignored) {
            }
            if (connection != null) connection.disconnect();
        }
    }

    private String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.ROOT, "%02x", b));
        }
        return sb.toString();
    }
}
