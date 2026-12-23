package com.luminalabs.aeges;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import java.nio.ByteBuffer;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

public final class VaultCrypto {
    private static final String STORE="AndroidKeyStore";
    private static final String ALIAS="aeges.password.vault.v1";
    private VaultCrypto() {}
    private static SecretKey key() throws Exception {
        KeyStore ks=KeyStore.getInstance(STORE); ks.load(null);
        if(ks.containsAlias(ALIAS)) return ((KeyStore.SecretKeyEntry)ks.getEntry(ALIAS,null)).getSecretKey();
        KeyGenerator gen=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,STORE);
        gen.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true).build());
        return gen.generateKey();
    }
    public static byte[] encrypt(byte[] plaintext) throws Exception {
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.ENCRYPT_MODE,key());
        byte[] iv=c.getIV(), body=c.doFinal(plaintext);
        return ByteBuffer.allocate(4+iv.length+body.length).putInt(iv.length).put(iv).put(body).array();
    }
    public static byte[] decrypt(byte[] encrypted) throws Exception {
        ByteBuffer b=ByteBuffer.wrap(encrypted); int n=b.getInt(); byte[] iv=new byte[n], body=new byte[b.remaining()-n];
        b.get(iv);b.get(body);Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,iv));return c.doFinal(body);
    }
}
