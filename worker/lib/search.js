import {json,now,id} from "./http.js";
const GROUPS={
 general:["duckduckgo","searxng","mojeek","wikipedia","wikidata","internet_archive"],
 programming:["stackoverflow","github","hackernews","devto","npm","pypi","maven","dockerhub"],
 academic:["arxiv","pubmed","semantic_scholar","crossref","openalex","doaj","core","paperity","base"],
 books:["openlibrary","gutenberg","google_books"],
 social:["reddit","lobsters","mastodon"], news:["gdelt","hackernews","rss_feeds"],
 education:["khanacademy","coursera","edx"]
};
const all=[...new Set(Object.values(GROUPS).flat())];
const enc=encodeURIComponent;
const result=(title,url,snippet,source,type="web",metadata={})=>({title,url,snippet:String(snippet||"").replace(/<[^>]*>/g,"").slice(0,500),source,type,metadata});
async function get(url,accept="application/json") {
 const r=await fetch(url,{headers:{"accept":accept,"user-agent":"AegesBrowser/1.0 (search; +https://aeges.app)"} ,signal:AbortSignal.timeout(9000)});
 if(!r.ok) throw new Error("source_http_"+r.status);
 return r;
}
const providers={
 wikipedia:async(q,n)=>{const d=await(await get("https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch="+enc(q)+"&format=json&srlimit="+n)).json();return(d.query?.search||[]).map(x=>result(x.title,"https://en.wikipedia.org/wiki/"+enc(x.title.replaceAll(" ","_")),x.snippet,"wikipedia","encyclopedia"));},
 wikidata:async(q,n)=>{const d=await(await get("https://www.wikidata.org/w/api.php?action=wbsearchentities&search="+enc(q)+"&language=en&format=json&limit="+n)).json();return(d.search||[]).map(x=>result(x.label,"https://www.wikidata.org/wiki/"+x.id,x.description,"wikidata","knowledge_graph"));},
 internet_archive:async(q,n)=>{const d=await(await get("https://archive.org/advancedsearch.php?q="+enc(q)+"&fl[]=identifier&fl[]=title&fl[]=description&rows="+n+"&output=json")).json();return(d.response?.docs||[]).map(x=>result(x.title||x.identifier,"https://archive.org/details/"+x.identifier,x.description,"internet_archive","archive"));},
 stackoverflow:async(q,n)=>{const d=await(await get("https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&q="+enc(q)+"&site=stackoverflow&pagesize="+n)).json();return(d.items||[]).map(x=>result(x.title,x.link,x.tags?.join(", "),"stackoverflow","programming",{score:x.score,answered:x.is_answered,tags:x.tags}));},
 github:async(q,n)=>{const d=await(await get("https://api.github.com/search/repositories?q="+enc(q)+"&per_page="+n)).json();return(d.items||[]).map(x=>result(x.full_name,x.html_url,x.description,"github","code_repository",{stars:x.stargazers_count,language:x.language,forks:x.forks_count}));},
 hackernews:async(q,n)=>{const d=await(await get("https://hn.algolia.com/api/v1/search?query="+enc(q)+"&hitsPerPage="+n)).json();return(d.hits||[]).map(x=>result(x.title||x.story_title,x.url||"https://news.ycombinator.com/item?id="+x.objectID,x.story_text||x.comment_text,"hackernews","tech_news",{points:x.points,author:x.author,comments:x.num_comments}));},
 devto:async(q,n)=>{const d=await(await get("https://dev.to/api/articles?tag="+enc(q)+"&per_page="+n)).json();return d.map(x=>result(x.title,x.url,x.description,"devto","blog",{author:x.user?.name,tags:x.tag_list,reactions:x.positive_reactions_count}));},
 npm:async(q,n)=>{const d=await(await get("https://registry.npmjs.org/-/v1/search?text="+enc(q)+"&size="+n)).json();return(d.objects||[]).map(x=>result(x.package.name,"https://www.npmjs.com/package/"+x.package.name,x.package.description,"npm","package",{version:x.package.version}));},
 pypi:async(q)=>{const d=await(await get("https://pypi.org/pypi/"+enc(q)+"/json")).json(),x=d.info||{};return[result(x.name||q,x.package_url,x.summary,"pypi","package",{version:x.version,author:x.author,license:x.license})];},
 maven:async(q,n)=>{const d=await(await get("https://search.maven.org/solrsearch/select?q="+enc(q)+"&rows="+n+"&wt=json")).json();return(d.response?.docs||[]).map(x=>result(x.g+":"+x.a,"https://search.maven.org/artifact/"+x.g+"/"+x.a,"Maven "+x.latestVersion,"maven","package",{version:x.latestVersion}));},
 dockerhub:async(q,n)=>{const d=await(await get("https://hub.docker.com/v2/search/repositories/?query="+enc(q)+"&page_size="+n)).json();return(d.results||[]).map(x=>result(x.repo_name,"https://hub.docker.com/r/"+x.repo_name,x.short_description,"dockerhub","container",{stars:x.star_count,pulls:x.pull_count}));},
 arxiv:async(q,n)=>{const xml=await(await get("https://export.arxiv.org/api/query?search_query=all:"+enc(q)+"&max_results="+n,"application/atom+xml")).text();return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(m=>{const x=m[1],v=k=>x.match(new RegExp("<"+k+"[^>]*>([\\s\\S]*?)</"+k+">"))?.[1]?.replace(/<[^>]+>/g,"").trim()||"";return result(v("title"),v("id"),v("summary"),"arxiv","academic_paper",{published:v("published")});});},
 pubmed:async(q,n)=>{const d=await(await get("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term="+enc(q)+"&retmax="+n+"&retmode=json")).json(),ids=d.esearchresult?.idlist||[];if(!ids.length)return[];const s=await(await get("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id="+ids.join(",")+"&retmode=json")).json();return ids.map(k=>result(s.result?.[k]?.title,"https://pubmed.ncbi.nlm.nih.gov/"+k+"/",s.result?.[k]?.pubdate,"pubmed","academic_paper",{pmid:k}));},
 semantic_scholar:async(q,n)=>{const d=await(await get("https://api.semanticscholar.org/graph/v1/paper/search?query="+enc(q)+"&limit="+n+"&fields=title,abstract,url,authors,year,citationCount")).json();return(d.data||[]).map(x=>result(x.title,x.url,x.abstract,"semantic_scholar","academic_paper",{authors:x.authors?.slice(0,5).map(a=>a.name),year:x.year,citations:x.citationCount}));},
 crossref:async(q,n)=>{const d=await(await get("https://api.crossref.org/works?query="+enc(q)+"&rows="+n)).json();return(d.message?.items||[]).map(x=>result(x.title?.[0],"https://doi.org/"+x.DOI,x.abstract,"crossref","academic_paper",{doi:x.DOI,publisher:x.publisher,year:x.published?.["date-parts"]?.[0]?.[0]}));},
 openalex:async(q,n)=>{const d=await(await get("https://api.openalex.org/works?search="+enc(q)+"&per-page="+n)).json();return(d.results||[]).map(x=>result(x.title,x.doi||x.id,"","openalex","academic_paper",{year:x.publication_year,citations:x.cited_by_count}));},
 doaj:async(q,n)=>{const d=await(await get("https://doaj.org/api/search/articles/"+enc(q)+"?pageSize="+n)).json();return(d.results||[]).map(x=>result(x.bibjson?.title,x.bibjson?.link?.[0]?.url,x.bibjson?.abstract,"doaj","academic_paper"));},
 core:async(q,n)=>{const d=await(await get("https://api.core.ac.uk/v3/search/works/?q="+enc(q)+"&limit="+n)).json();return(d.results||[]).map(x=>result(x.title,x.downloadUrl||x.sourceFulltextUrls?.[0],x.abstract,"core","academic_paper"));},
 paperity:async(q,n)=>{const html=await(await get("https://paperity.org/search/"+enc(q),"text/html")).text();return [...html.matchAll(/<div[^>]+class=["'][^"']*paper-item[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi)].slice(0,n).map(m=>{const a=m[1].match(/<a[^>]+href=["']([^"']*\/p\/[^"']*)["'][^>]*>([\s\S]*?)<\/a>/i);return a?result(a[2].replace(/<[^>]+>/g,""),new URL(a[1],"https://paperity.org").href,m[1].replace(/<[^>]+>/g," ").slice(0,300),"paperity","academic_paper"):null;}).filter(Boolean);},
 base:async(q,n)=>{const html=await(await get("https://www.base-search.net/Search/Results?lookfor="+enc(q)+"&type=all","text/html")).text();return [...html.matchAll(/<div[^>]+class=["'][^"']*result-item[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi)].slice(0,n).map(m=>{const a=m[1].match(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);return a?result(a[2].replace(/<[^>]+>/g,""),new URL(a[1],"https://www.base-search.net").href,m[1].replace(/<[^>]+>/g," ").slice(0,300),"base","academic_paper"):null;}).filter(Boolean);},
 openlibrary:async(q,n)=>{const d=await(await get("https://openlibrary.org/search.json?q="+enc(q)+"&limit="+n)).json();return(d.docs||[]).map(x=>result(x.title,"https://openlibrary.org"+x.key,(x.author_name||[]).join(", "),"openlibrary","book",{year:x.first_publish_year}));},
 gutenberg:async(q,n)=>{const d=await(await get("https://gutendex.com/books?search="+enc(q))).json();return(d.results||[]).slice(0,n).map(x=>result(x.title,"https://www.gutenberg.org/ebooks/"+x.id,"Author: "+(x.authors||[]).map(a=>a.name).join(", "),"gutenberg","book",{id:x.id,authors:(x.authors||[]).map(a=>a.name),downloads:x.download_count}));},
 google_books:async(q,n)=>{const d=await(await get("https://www.googleapis.com/books/v1/volumes?q="+enc(q)+"&maxResults="+n)).json();return(d.items||[]).map(x=>result(x.volumeInfo?.title,x.volumeInfo?.infoLink,x.volumeInfo?.description,"google_books","book",{authors:x.volumeInfo?.authors,year:x.volumeInfo?.publishedDate}));},
 reddit:async(q,n)=>{const d=await(await get("https://www.reddit.com/search.json?q="+enc(q)+"&limit="+n,"application/json")).json();return(d.data?.children||[]).map(x=>result(x.data.title,"https://www.reddit.com"+x.data.permalink,x.data.selftext,"reddit","social",{score:x.data.score,subreddit:x.data.subreddit}));},
 lobsters:async(q,n)=>{const d=await(await get("https://lobste.rs/search.json?q="+enc(q))).json();return d.slice(0,n).map(x=>result(x.title,x.url||"https://lobste.rs/s/"+x.short_id,x.description,"lobsters","social",{score:x.score}));},
 mastodon:async(q,n)=>{for(const host of ["mastodon.social","mstdn.social","fosstodon.org"]){try{const d=await(await get("https://"+host+"/api/v2/search?q="+enc(q)+"&type=statuses&limit="+n)).json();if(d.statuses?.length)return d.statuses.map(x=>result(x.account?.display_name||x.account?.username,x.url,x.content,"mastodon","social",{username:x.account?.username,followers:x.account?.followers_count}));}catch{}}return[];},
 gdelt:async(q,n)=>{const d=await(await get("https://api.gdeltproject.org/api/v2/doc/doc?query="+enc(q)+"&mode=ArtList&format=json&maxrecords="+Math.min(n,50))).json();return(d.articles||[]).map(x=>result(x.title,x.url,x.domain,"gdelt","news",{date:x.seendate,domain:x.domain}));},
 khanacademy:async(q,n)=>{const d=await(await get("https://www.khanacademy.org/api/internal/search/scratchpads?query="+enc(q)+"&limit="+n)).json();return(d.scratchpads||[]).map(x=>result(x.title,"https://www.khanacademy.org/"+String(x.url||"").replace(/^\//,""),x.description,"khanacademy","education"));},
 coursera:async(q,n)=>{const html=await(await get("https://www.coursera.org/search?query="+enc(q),"text/html")).text();return [...html.matchAll(/<div[^>]+class=["'][^"']*card-container[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi)].slice(0,n).map(m=>{const a=m[1].match(/<a[^>]+href=["']([^"']*\/learn\/[^"']*)["'][^>]*>/i),t=m[1].match(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/i);return a&&t?result(t[1].replace(/<[^>]+>/g,""),new URL(a[1],"https://www.coursera.org").href,"","coursera","education"):null;}).filter(Boolean);},
 edx:async(q,n)=>{const html=await(await get("https://www.edx.org/search?q="+enc(q),"text/html")).text();return [...html.matchAll(/<div[^>]+class=["'][^"']*course-card[^"']*["'][^>]*>([\s\S]*?)<\/div>/gi)].slice(0,n).map(m=>{const a=m[1].match(/<a[^>]+href=["']([^"']*\/course\/[^"']*)["'][^>]*>/i),t=m[1].match(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/i);return a&&t?result(t[1].replace(/<[^>]+>/g,""),new URL(a[1],"https://www.edx.org").href,"","edx","education"):null;}).filter(Boolean);},
 rss_feeds:async(q,n)=>{const feeds=["https://feeds.bbci.co.uk/news/rss.xml","https://www.aljazeera.com/xml/rss/all.xml","https://feeds.npr.org/1001/rss.xml","https://feeds.arstechnica.com/arstechnica/index","https://techcrunch.com/feed/"];const pages=await Promise.allSettled(feeds.map(async feed=>({feed,xml:await(await get(feed,"application/rss+xml,application/atom+xml,application/xml")).text()})));const out=[];const text=(x,tag)=>{const start=x.indexOf("<"+tag);if(start<0)return"";const open=x.indexOf(">",start);const end=x.indexOf("</"+tag+">",open);return end<0?"":x.slice(open+1,end).replaceAll("<![CDATA[","").replaceAll("]]>","").replace(/<[^>]*>/g," ").replace(/&amp;/g,"&").trim();};for(const p of pages){if(p.status!=="fulfilled")continue;const xml=p.value.xml,tag=xml.includes("<item")?"item":"entry",close="</"+tag+">";for(const part of xml.split("<"+tag).slice(1)){const entry=part.slice(part.indexOf(">")+1).split(close)[0],title=text(entry,"title"),link=entry.match(/href="([^"]+)"/i)?.[1]||text(entry,"link"),desc=text(entry,"description")||text(entry,"summary");if((title+" "+desc).toLowerCase().includes(q.toLowerCase())&&link.startsWith("http"))out.push(result(title,link,desc,"rss","news",{feed:p.value.feed}));if(out.length>=n)break;}if(out.length>=n)break;}return out.slice(0,n);},
 duckduckgo:async(q,n)=>{const html=await(await get("https://html.duckduckgo.com/html/?q="+enc(q),"text/html")).text();return [...html.matchAll(/<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)].slice(0,n).map(m=>result(m[2].replace(/<[^>]+>/g,""),m[1],"","duckduckgo","web"));},
 searxng:async(q,n)=>{for(const host of ["https://searx.be","https://searx.tiekoetter.com","https://searx.fmac.xyz"]){try{const d=await(await get(host+"/search?q="+enc(q)+"&format=json")).json();if(d.results?.length)return d.results.slice(0,n).map(x=>result(x.title,x.url,x.content,"searxng","web"));}catch{}}return[];},
 mojeek:async(q)=>[result("Mojeek search: "+q,"https://www.mojeek.com/search?q="+enc(q),"Web search","mojeek","web")]
};
async function mapLimited(items,limit,fn){const out=new Array(items.length);let next=0;await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{while(true){const i=next++;if(i>=items.length)return;try{out[i]={status:"fulfilled",value:await fn(items[i])};}catch(reason){out[i]={status:"rejected",reason};}}}));return out;}
function rank(items,q) {
 const terms=q.toLowerCase().split(/\s+/).filter(Boolean);
 return items.map((x,i)=>{const title=(x.title||"").toLowerCase(),text=(title+" "+(x.snippet||"").toLowerCase()),hits=terms.filter(t=>text.includes(t)).length;
 const exact=title===q.toLowerCase()?4:title.includes(q.toLowerCase())?2:0;
 const score=hits*2+exact+(x.metadata?.score||x.metadata?.stars||0)*0.002+Math.max(0,1-i/Math.max(items.length,1));
 return {...x,rankScore:Number(score.toFixed(3))};}).sort((a,b)=>b.rankScore-a.rankScore);
}
export async function searchRoutes(request,env,path) {
 if(!path.startsWith("/api/v1/search") && !path.startsWith("/api/v1/autocomplete")) return null;
 const u=new URL(request.url),q=(u.searchParams.get("q")||"").trim();
 if(path==="/api/v1/autocomplete") {
  if(!q)return json({query:q,suggestions:[]});
  const [wiki,ddg]=await Promise.allSettled([
   fetch("https://en.wikipedia.org/w/api.php?action=opensearch&search="+enc(q)+"&limit=10&format=json").then(r=>r.ok?r.json():[]),
   fetch("https://duckduckgo.com/ac/?q="+enc(q)+"&type=list").then(r=>r.ok?r.json():[])
  ]);
  const values=[...(wiki.status==="fulfilled"?(wiki.value[1]||[]):[]),...(ddg.status==="fulfilled"?ddg.value.map(x=>x.phrase).filter(Boolean):[])],seen=new Set(),suggestions=values.filter(x=>{const k=String(x).toLowerCase();if(seen.has(k))return false;seen.add(k);return true;}).slice(0,10);
  return json({query:q,suggestions});
 }
 if(!q)return json({error:"A search query is required."},400);
 if(q.length>300)return json({error:"Search query too long."},413);
 const type=u.searchParams.get("type")||"all",limit=Math.min(50,Math.max(1,Number(u.searchParams.get("limit")||20))),page=Math.max(1,Number(u.searchParams.get("page")||1));
 const sources=type==="all"?all:(GROUPS[type]||GROUPS.general);
 const cacheKey=await crypto.subtle.digest("SHA-256",new TextEncoder().encode([q,type,limit,page].join("|")));
 const key=[...new Uint8Array(cacheKey)].map(x=>x.toString(16).padStart(2,"0")).join("");
 const cached=await env.DB.prepare("SELECT response_json FROM search_cache WHERE cache_key=? AND expires_at>?").bind(key,now()).first();
 if(cached)return json(JSON.parse(cached.response_json));
 const settled=await mapLimited(sources,15,s=>providers[s]?providers[s](q,Math.min(limit,10)):Promise.resolve([]));
 const combined=settled.flatMap(x=>x.status==="fulfilled"?x.value:[]).filter(x=>x?.url?.startsWith("http"));
 const unique=[...new Map(combined.map(x=>[x.url,x])).values()],ranked=rank(unique,q),results=ranked.slice((page-1)*limit,page*limit);
 const response={query:q,type,page,limit,total:ranked.length,results,sourcesAttempted:sources.length,sourcesSucceeded:settled.filter(x=>x.status==="fulfilled").length,timestamp:new Date().toISOString()};
 await env.DB.prepare("INSERT OR REPLACE INTO search_cache(cache_key,response_json,expires_at,created_at) VALUES(?,?,?,?)").bind(key,JSON.stringify(response),now()+3600,now()).run();\n await env.DB.prepare("DELETE FROM search_cache WHERE cache_key NOT IN (SELECT cache_key FROM search_cache ORDER BY created_at DESC LIMIT 1000)").run();
 return json(response);
}
export const searchSourceCatalog=()=>({categories:GROUPS,sources:all});
