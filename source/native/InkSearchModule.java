package com.inksearch;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.media.ExifInterface;
import android.os.Environment;
import android.text.Html;
import com.facebook.react.bridge.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.*;
import org.json.JSONObject;

/** Bounded HTTPS GETs and static image decoding. No WebView, service, scheduler or upload API. */
public final class InkSearchModule extends ReactContextBaseJavaModule implements LifecycleEventListener {
  private static final int IMAGE_LIMIT=12*1024*1024, TEXT_LIMIT=2*1024*1024;
  private static final String UA="InkSearch/0.1 (Supernote image-import plugin; https://github.com/9tpn86vnb2-png/crosspoint-wiki-x4/tree/supernote-inksearch)";
  private final ExecutorService executor=Executors.newFixedThreadPool(2);
  private final Set<HttpURLConnection> connections=ConcurrentHashMap.newKeySet();
  private final AtomicInteger epoch=new AtomicInteger();
  private volatile File cache;
  private final File exports=new File(Environment.getExternalStorageDirectory(),"MyStyle/InkSearch");
  interface Work { Object run(int ticket) throws Exception; }
  private static final class Response {
    final byte[] bytes; final String type; final URL url;
    Response(byte[] b,String t,URL u) {bytes=b;type=t;url=u;}
  }
  public InkSearchModule(ReactApplicationContext context) { super(context); context.addLifecycleEventListener(this); }
  @Override public String getName() { return "InkSearchIO"; }
  private void task(Promise promise,Work work) {
    final int ticket=epoch.get();
    try { executor.execute(()->{
      try { check(ticket); Object result=work.run(ticket); check(ticket); promise.resolve(result); }
      catch (OutOfMemoryError e) { promise.reject("IMAGE_MEMORY","Image exceeded available memory. Try a smaller image."); }
      catch (Exception e) { promise.reject("INKSEARCH",e.getMessage()==null?e.getClass().getSimpleName():e.getMessage(),e); }
    }); } catch (RejectedExecutionException e) { promise.reject("CLOSED","InkSearch is closed. Reopen the plugin."); }
  }
  private void check(int ticket) throws IOException { if(ticket!=epoch.get() || Thread.currentThread().isInterrupted()) throw new IOException("Operation cancelled."); }
  private void stopNetwork() {epoch.incrementAndGet(); for(HttpURLConnection c:connections)c.disconnect(); connections.clear();}
  @ReactMethod public void cancelAll(Promise p) {stopNetwork();p.resolve(true);}
  @Override public void onHostResume() {}
  @Override public void onHostPause() {stopNetwork();}
  @Override public void onHostDestroy() {stopNetwork();}
  @Override public void invalidate() {stopNetwork();executor.shutdownNow();getReactApplicationContext().removeLifecycleEventListener(this);super.invalidate();}

  @ReactMethod public void initialize(String directory,Promise p) {task(p,t->{
    if(directory==null || directory.isEmpty()) throw new IOException("The plugin host did not provide a private directory.");
    File root=new File(directory).getCanonicalFile();
    if(!root.isAbsolute() || !root.isDirectory()) throw new IOException("The plugin private directory is unavailable.");
    File dest=new File(root,"inksearch-cache").getCanonicalFile();
    if(!dest.getPath().startsWith(root.getPath()+File.separator)) throw new IOException("Invalid cache location.");
    if(!dest.exists() && !dest.mkdirs()) throw new IOException("Cannot create the image cache.");
    cache=dest; trimCache(); return true;
  });}
  private File cacheDir() throws IOException {if(cache==null)throw new IOException("Image storage is not ready. Close and reopen InkSearch.");return cache;}
  private synchronized void trimCache() {
    if(cache==null)return;
    File[] list=cache.listFiles((d,n)->n.startsWith("ink-") && (n.endsWith(".png") || n.endsWith(".tmp")));
    if(list==null)return;
    Arrays.sort(list,Comparator.comparingLong(File::lastModified).reversed());
    long total=0; for(int i=0;i<list.length;i++){total+=list[i].length();if(i>=32 || total>48L*1024*1024 || list[i].getName().endsWith(".tmp"))list[i].delete();}
  }
  private static URL publicURL(String input) throws Exception {
    if(input==null || input.length()>8192)throw new IOException("Invalid URL.");
    URI uri=new URI(input.trim());
    if(!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost()==null || uri.getUserInfo()!=null)throw new IOException("Use a public HTTPS URL without a username or password.");
    if(uri.getPort()!=-1 && uri.getPort()!=443)throw new IOException("Only standard HTTPS port 443 is supported.");
    String host=uri.getHost().toLowerCase(Locale.ROOT);
    if(host.equals("localhost") || host.endsWith(".localhost") || host.endsWith(".local"))throw new IOException("Local-network URLs are not supported.");
    for(InetAddress address:InetAddress.getAllByName(host)) {
      byte[] a=address.getAddress();
      if(address.isAnyLocalAddress()||address.isLoopbackAddress()||address.isLinkLocalAddress()||address.isSiteLocalAddress()||address.isMulticastAddress()
        ||(a.length==16 && (a[0]&0xfe)==0xfc) || (a.length==4 && (a[0]&255)==100 && ((a[1]&255)>=64 && (a[1]&255)<=127)))
        throw new IOException("Local or private network addresses are not supported.");
    }
    return uri.toURL();
  }
  private Response get(String input,int limit,int ticket) throws Exception {
    URL url=publicURL(input);
    for(int redirect=0;redirect<=5;redirect++) {
      check(ticket); HttpURLConnection c=(HttpURLConnection)url.openConnection(); connections.add(c);
      try {
        c.setConnectTimeout(18000);c.setReadTimeout(22000);c.setInstanceFollowRedirects(false);c.setUseCaches(false);
        c.setRequestProperty("User-Agent",UA);c.setRequestProperty("Accept-Encoding","identity");c.setRequestProperty("Accept","*/*");
        int status=c.getResponseCode();
        if(status==301 || status==302 || status==303 || status==307 || status==308) {
          String location=c.getHeaderField("Location");if(location==null)throw new IOException("Redirect has no destination.");
          url=publicURL(url.toURI().resolve(location).toString());continue;
        }
        if(status==429)throw new IOException("This service is rate-limiting requests. Try the other image source or try again later.");
        if(status<200 || status>=300)throw new IOException("The website returned HTTP "+status+". It may block image downloads or be unavailable.");
        long length=c.getContentLengthLong(); if(length>limit)throw new IOException("Download is too large (limit "+(limit/1024/1024)+" MB).");
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        try(InputStream in=c.getInputStream()) {byte[] buffer=new byte[16384];int n;while((n=in.read(buffer))!=-1){check(ticket);if(out.size()+n>limit)throw new IOException("Download exceeded the size limit.");out.write(buffer,0,n);}}
        return new Response(out.toByteArray(),c.getContentType()==null?"":c.getContentType().toLowerCase(Locale.ROOT),url);
      } finally {connections.remove(c);c.disconnect();}
    }
    throw new IOException("Too many redirects.");
  }
  @ReactMethod public void fetchText(String url,Promise p) {task(p,t->{
    Response r=get(url,TEXT_LIMIT,t); if(!(r.type.contains("json")||r.type.startsWith("text/")))throw new IOException("Expected text or JSON from this address.");
    return new String(r.bytes,StandardCharsets.UTF_8);
  });}
  private static String hash(String text) throws Exception {
    byte[] digest=MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8));StringBuilder b=new StringBuilder();
    for(byte n:digest)b.append(String.format(Locale.ROOT,"%02x",n&255));return b.toString();
  }
  private static WritableMap info(File f) throws IOException {
    BitmapFactory.Options o=new BitmapFactory.Options();o.inJustDecodeBounds=true;BitmapFactory.decodeFile(f.getAbsolutePath(),o);
    if(o.outWidth<=0 || o.outHeight<=0)throw new IOException("The cached image is invalid.");
    WritableMap m=Arguments.createMap();m.putString("path",f.getAbsolutePath());m.putInt("width",o.outWidth);m.putInt("height",o.outHeight);return m;
  }
  @ReactMethod public void image(String url,int maxEdge,Promise p) {task(p,t->{
    if(maxEdge<160 || maxEdge>1600)throw new IOException("Unsupported image size.");
    File dir=cacheDir(),out=new File(dir,"ink-"+hash(url+":"+maxEdge)+".png");
    if(out.isFile()) {try {WritableMap result=info(out);out.setLastModified(System.currentTimeMillis());return result;}catch(IOException e){out.delete();}}
    Response r=get(url,IMAGE_LIMIT,t);
    if(!(r.type.startsWith("image/") || r.type.startsWith("application/octet-stream")))throw new IOException("This URL did not return an image. Use Find images on page for a webpage link.");
    if(r.type.contains("svg"))throw new IOException("Raw SVG is not supported. Choose a PNG/JPEG or a rendered search preview.");
    File raw=File.createTempFile("ink-",".tmp",dir),temp=File.createTempFile("ink-",".tmp",dir);
    Bitmap decoded=null,oriented=null,flat=null;
    try {
      try(FileOutputStream stream=new FileOutputStream(raw)){stream.write(r.bytes);}
      BitmapFactory.Options opts=new BitmapFactory.Options();opts.inJustDecodeBounds=true;BitmapFactory.decodeFile(raw.getAbsolutePath(),opts);
      if(opts.outWidth<=0 || opts.outHeight<=0)throw new IOException("Unsupported or corrupt image.");
      if((long)opts.outWidth*opts.outHeight>40000000L || Math.max(opts.outWidth,opts.outHeight)>20000)throw new IOException("Source image dimensions are too large. Choose a smaller version.");
      opts.inSampleSize=1;while(Math.max(opts.outWidth,opts.outHeight)/opts.inSampleSize>maxEdge*2)opts.inSampleSize*=2;
      opts.inJustDecodeBounds=false;opts.inPreferredConfig=Bitmap.Config.ARGB_8888;
      check(t);decoded=BitmapFactory.decodeFile(raw.getAbsolutePath(),opts);if(decoded==null)throw new IOException("Could not decode this image.");
      Matrix matrix=new Matrix();
      try {int orientation=new ExifInterface(raw.getAbsolutePath()).getAttributeInt(ExifInterface.TAG_ORIENTATION,1);
        switch(orientation){case 2:matrix.setScale(-1,1);break;case 3:matrix.setRotate(180);break;case 4:matrix.setScale(1,-1);break;
          case 5:matrix.setRotate(90);matrix.postScale(-1,1);break;case 6:matrix.setRotate(90);break;case 7:matrix.setRotate(-90);matrix.postScale(-1,1);break;case 8:matrix.setRotate(-90);break;default:break;}
      }catch(IOException ignored){}
      oriented=matrix.isIdentity()?decoded:Bitmap.createBitmap(decoded,0,0,decoded.getWidth(),decoded.getHeight(),matrix,true);
      double scale=Math.min(1.0,(double)maxEdge/Math.max(oriented.getWidth(),oriented.getHeight()));
      int w=Math.max(1,(int)Math.round(oriented.getWidth()*scale)),h=Math.max(1,(int)Math.round(oriented.getHeight()*scale));
      flat=Bitmap.createBitmap(w,h,Bitmap.Config.ARGB_8888);Canvas canvas=new Canvas(flat);canvas.drawColor(Color.WHITE);
      canvas.drawBitmap(oriented,null,new android.graphics.Rect(0,0,w,h),new Paint(Paint.ANTI_ALIAS_FLAG|Paint.FILTER_BITMAP_FLAG));
      check(t);try(FileOutputStream stream=new FileOutputStream(temp)){if(!flat.compress(Bitmap.CompressFormat.PNG,100,stream))throw new IOException("Image conversion failed.");stream.getFD().sync();}
      check(t);if(!temp.renameTo(out))throw new IOException("Could not save image cache.");
      return info(out);
    } finally {raw.delete();temp.delete();if(flat!=null)flat.recycle();if(oriented!=null && oriented!=decoded)oriented.recycle();if(decoded!=null)decoded.recycle();}
  });}
  private static String plain(String s) {return Html.fromHtml(s==null?"":s,Html.FROM_HTML_MODE_LEGACY).toString().replaceAll("\\s+"," ").trim();}
  private static Map<String,String> attrs(String tag) {
    Map<String,String> a=new HashMap<>();Matcher m=Pattern.compile("([a-zA-Z_:][-a-zA-Z0-9_:.]*)\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))").matcher(tag);
    while(m.find())a.put(m.group(1).toLowerCase(Locale.ROOT),plain(m.group(2)!=null?m.group(2):m.group(3)!=null?m.group(3):m.group(4)));return a;
  }
  @ReactMethod public void scanPage(String url,Promise p) {task(p,t->{
    Response r=get(url,TEXT_LIMIT,t);if(!(r.type.contains("html") || r.type.startsWith("text/")))throw new IOException("This is not an HTML page. Use Open image URL for a direct image link.");
    String html=new String(r.bytes,StandardCharsets.UTF_8).replaceAll("(?is)<script\\b[^>]*>.*?</script\\s*>","").replaceAll("(?s)<!--.*?-->","");
    Matcher matcher=Pattern.compile("(?is)<(?:img|meta)\\b[^>]{0,12000}>").matcher(html);
    WritableArray out=Arguments.createArray();Set<String> seen=new HashSet<>();
    while(matcher.find() && seen.size()<32) {
      check(t);String tag=matcher.group();Map<String,String>a=attrs(tag);String src=null;
      if(tag.toLowerCase(Locale.ROOT).startsWith("<img")){src=a.get("src");if(src==null || src.startsWith("data:"))src=a.get("data-src");}
      else if("og:image".equals(a.get("property")) || "twitter:image".equals(a.get("name")))src=a.get("content");
      if(src==null || src.startsWith("data:") || src.startsWith("javascript:"))continue;
      URI resolved;try {resolved=r.url.toURI().resolve(src);}catch(Exception e){continue;}
      if(!"https".equalsIgnoreCase(resolved.getScheme()) || resolved.getHost()==null || resolved.getUserInfo()!=null)continue;
      String image=resolved.toString();if(!seen.add(image))continue;
      WritableMap item=Arguments.createMap();item.putString("id","url:"+seen.size());item.putString("provider","webpage");
      String title=a.get("alt");if(title==null || title.trim().isEmpty())title="Image "+seen.size()+" from "+r.url.getHost();
      item.putString("title",title.substring(0,Math.min(180,title.length())));item.putString("thumbUrl",image);item.putString("imageUrl",image);
      item.putString("sourceUrl",r.url.toString());item.putString("originalUrl",image);item.putString("creator","");item.putString("license","Unknown - check source rights");out.pushMap(item);
    }
    return out;
  });}
  @ReactMethod public void exportImage(String path,String sourceJson,Promise p) {task(p,t->{
    File src=new File(path).getCanonicalFile();
    if(!src.getPath().startsWith(cacheDir().getCanonicalPath()+File.separator) || !src.getName().endsWith(".png") || !src.isFile())throw new IOException("Only prepared InkSearch images can be saved.");
    if(src.length()>16L*1024*1024)throw new IOException("Prepared image is too large.");
    if(sourceJson==null || sourceJson.length()>32768)throw new IOException("Invalid source record.");
    JSONObject record=new JSONObject(sourceJson);
    if(!exports.exists() && !exports.mkdirs())throw new IOException("Cannot create MyStyle/InkSearch. Check file-write permission and free storage.");
    String name="InkSearch-"+System.currentTimeMillis()+"-"+UUID.randomUUID().toString().substring(0,8);
    File png=new File(exports,name+".png"),json=new File(exports,name+".source.json"),pngTemp=new File(exports,name+".png.part"),jsonTemp=new File(exports,name+".json.part");
    if(png.exists() || json.exists())throw new IOException("Save-name collision. Try again.");
    record.put("savedImage",png.getName());
    try {
      try(InputStream in=new FileInputStream(src);FileOutputStream out=new FileOutputStream(pngTemp)){byte[] b=new byte[16384];int n;while((n=in.read(b))!=-1){check(t);out.write(b,0,n);}out.getFD().sync();}
      try(FileOutputStream out=new FileOutputStream(jsonTemp)){out.write(record.toString(2).getBytes(StandardCharsets.UTF_8));out.getFD().sync();}
      check(t);if(!jsonTemp.renameTo(json))throw new IOException("Cannot save the source record.");
      if(!pngTemp.renameTo(png))throw new IOException("Cannot save the image. A source record may remain in MyStyle/InkSearch.");
      return info(png);
    } finally {pngTemp.delete();jsonTemp.delete();}
  });}
}
