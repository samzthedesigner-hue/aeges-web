package com.luminalabs.aeges;

import android.net.Uri;
import java.util.*;

public final class AdBlocker {
    private static final Set<String> BLOCKED = new HashSet<>(Arrays.asList(
        "doubleclick.net","googlesyndication.com","googleadservices.com","adnxs.com",
        "adsrvr.org","taboola.com","outbrain.com","scorecardresearch.com",
        "amazon-adsystem.com","adservice.google.com","pagead2.googlesyndication.com"
    ));
    private AdBlocker() {}
    public static boolean shouldBlock(String raw) {
        try {
            Uri u=Uri.parse(raw); String host=u.getHost();
            if(host==null) return false;
            host=host.toLowerCase(Locale.ROOT);
            for(String domain:BLOCKED) if(host.equals(domain)||host.endsWith("."+domain)) return true;
        } catch(Exception ignored) {}
        return false;
    }
}
