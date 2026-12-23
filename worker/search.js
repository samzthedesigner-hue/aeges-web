const SOURCES = {
  general: ["duckduckgo_html", "searx", "mojeek", "wikipedia", "wikidata", "archive", "hackernews"],
  programming: ["stackoverflow", "github", "hackernews", "devto", "npm", "pypi", "maven", "dockerhub", "gitlab", "crates", "rubygems", "nuget"],
  academic: ["crossref", "openalex", "arxiv", "pubmed", "semantic_scholar", "doaj", "europe_pmc", "openaire", "core", "paperity", "base"],
  books: ["openlibrary", "gutenberg", "google_books", "archive"],
  news: ["gdelt", "hackernews"],
  social: ["reddit", "hackernews", "lobsters", "mastodon"],
  education: ["wikipedia", "openalex", "gutenberg", "crossref", "khanacademy", "coursera_public", "edx_public"],
  all: ["searx", "wikipedia", "wikidata", "archive", "hackernews", "github", "crossref"]
};

const clean = (value, max = 500) => String(value ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const validHttpUrl = (value) => {
  try { const u = new URL(value); return u.protocol === "https:" || u.protocol === "http:"; }
  catch { return false; }
};
function item(title, url, snippet, source, type = "web", metadata = {}) {
  if (!title || !validHttpUrl(url)) return null;
  return { title: clean(title, 240), url, snippet: clean(snippet, 400), source, type, ...(Object.keys(metadata).length ? { metadata } : {}) };
}
async function getText(url, timeout = 7000) {
  const response = await fetch(url, { headers: { "user-agent": "AegesBrowser/0.3" }, signal: AbortSignal.timeout(timeout) });
  if (!response.ok) throw new Error("upstream status " + response.status);
  return response.text();
}
async function getJson(url, timeout = 7000) {
  const response = await fetch(url, {
    headers: { "accept": "application/json", "user-agent": "AegesBrowser/0.3 (+https://github.com/samzthedesigner-hue/aeges-web)" },
    signal: AbortSignal.timeout(timeout)
  });
  if (!response.ok) throw new Error("upstream status " + response.status);
  return response.json();
}
const enc = encodeURIComponent;
const providers = {
  async searx(q,n) {
    const hosts=["https://searx.be","https://search.sapti.me","https://searx.tiekoetter.com"];
    const attempts=await Promise.allSettled(hosts.map(host=>getJson(host+"/search?q="+enc(q)+"&format=json",2500)));
    for(const attempt of attempts){if(attempt.status!=="fulfilled")continue;const results=(attempt.value.results||[]).slice(0,n).map(x=>item(x.title,x.url,x.content,"searxng","web")).filter(Boolean);if(results.length)return results;}
    return [];
  },
  async wikipedia(q,n) {
    const d=await getJson("https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch="+enc(q)+"&format=json&srlimit="+n+"&origin=*");
    return (d.query?.search||[]).map(x=>item(x.title,"https://en.wikipedia.org/wiki/"+enc(x.title.replace(/ /g,"_")),x.snippet,"wikipedia","encyclopedia")).filter(Boolean);
  },
  async wikidata(q,n) {
    const d=await getJson("https://www.wikidata.org/w/api.php?action=wbsearchentities&search="+enc(q)+"&language=en&format=json&limit="+n);
    return (d.search||[]).map(x=>item(x.label,"https://www.wikidata.org/wiki/"+x.id,x.description,"wikidata","knowledge_graph")).filter(Boolean);
  },
  async archive(q,n) {
    const d=await getJson("https://archive.org/advancedsearch.php?q="+enc(q)+"&fl[]=identifier&fl[]=title&fl[]=description&rows="+n+"&output=json");
    return (d.response?.docs||[]).map(x=>item(x.title||x.identifier,"https://archive.org/details/"+enc(x.identifier),x.description,"internet_archive","archive")).filter(Boolean);
  },
  async stackoverflow(q,n) {
    const d=await getJson("https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&q="+enc(q)+"&site=stackoverflow&pagesize="+n);
    return (d.items||[]).map(x=>item(x.title,x.link,x.tags?.join(", "),"stackoverflow","programming",{score:x.score,answered:x.is_answered,tags:x.tags})).filter(Boolean);
  },
  async github(q,n) {
    const d=await getJson("https://api.github.com/search/repositories?q="+enc(q)+"&per_page="+n);
    return (d.items||[]).map(x=>item(x.full_name,x.html_url,x.description,"github","code_repository",{stars:x.stargazers_count,language:x.language,forks:x.forks_count})).filter(Boolean);
  },
  async hackernews(q,n) {
    const d=await getJson("https://hn.algolia.com/api/v1/search?query="+enc(q)+"&hitsPerPage="+n);
    return (d.hits||[]).map(x=>item(x.title||x.story_title,x.url||"https://news.ycombinator.com/item?id="+x.objectID,x.story_text||x.comment_text,"hackernews","tech_news",{points:x.points,author:x.author,comments:x.num_comments})).filter(Boolean);
  },
  async devto(q,n) {
    const d=await getJson("https://dev.to/api/articles?per_page="+n+"&tag="+enc(q));
    return (d||[]).map(x=>item(x.title,x.url,x.description,"devto","blog",{author:x.user?.name,tags:x.tag_list,reactions:x.positive_reactions_count})).filter(Boolean);
  },
  async npm(q,n) {
    const d=await getJson("https://registry.npmjs.org/-/v1/search?text="+enc(q)+"&size="+n);
    return (d.objects||[]).map(x=>item(x.package?.name,"https://www.npmjs.com/package/"+enc(x.package?.name||""),x.package?.description,"npm","package",{version:x.package?.version})).filter(Boolean);
  },
  async pypi(q) {
    const d=await getJson("https://pypi.org/pypi/"+enc(q)+"/json");
    return [item(d.info?.name,d.info?.package_url,d.info?.summary,"pypi","package",{version:d.info?.version})].filter(Boolean);
  },
  async crossref(q,n) {
    const d=await getJson("https://api.crossref.org/works?query="+enc(q)+"&rows="+n);
    return (d.message?.items||[]).map(x=>item(x.title?.[0],x.URL,x.abstract,"crossref","academic",{published:x.published?.['date-parts']?.[0]?.join("-"),doi:x.DOI})).filter(Boolean);
  },
  async openalex(q,n) {
    const d=await getJson("https://api.openalex.org/works?search="+enc(q)+"&per-page="+n);
    return (d.results||[]).map(x=>item(x.title,x.doi||x.primary_location?.landing_page_url,x.abstract_inverted?Object.entries(x.abstract_inverted).flatMap(([w,ps])=>ps.map(p=>[p,w])).sort((a,b)=>a[0]-b[0]).map(x=>x[1]).join(" "):"", "openalex","academic",{year:x.publication_year,cited_by:x.cited_by_count})).filter(Boolean);
  },
  async arxiv(q,n) {
    const d=await getJson("https://export.arxiv.org/api/query?search_query=all:"+enc(q)+"&max_results="+n);
    const xml=String(d);
    return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(m=>{
      const part=m[1], title=part.match(/<title>([\s\S]*?)<\/title>/)?.[1], link=part.match(/<id>([\s\S]*?)<\/id>/)?.[1], summary=part.match(/<summary>([\s\S]*?)<\/summary>/)?.[1];
      return item(title,link,summary,"arxiv","academic");
    }).filter(Boolean);
  },
  async pubmed(q,n) {
    const d=await getJson("https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax="+n+"&term="+enc(q));
    return (d.esearchresult?.idlist||[]).map(id=>item("PubMed article "+id,"https://pubmed.ncbi.nlm.nih.gov/"+id+"/","Open PubMed record","pubmed","academic")).filter(Boolean);
  },
  async openlibrary(q,n) {
    const d=await getJson("https://openlibrary.org/search.json?q="+enc(q)+"&limit="+n);
    return (d.docs||[]).map(x=>item(x.title,"https://openlibrary.org"+x.key,[x.author_name?.join(", "),x.first_publish_year].filter(Boolean).join(" · "),"openlibrary","book")).filter(Boolean);
  },
  async gutenberg(q,n) {
    const d=await getJson("https://gutendex.com/books/?search="+enc(q));
    return (d.results||[]).slice(0,n).map(x=>item(x.title,"https://www.gutenberg.org/ebooks/"+x.id,x.authors?.map(a=>a.name).join(", "),"gutenberg","book")).filter(Boolean);
  },
  async maven(q,n) {
    const d=await getJson("https://search.maven.org/solrsearch/select?q="+enc(q)+"&rows="+n+"&wt=json");
    return (d.response?.docs||[]).map(x=>item((x.g||"")+":"+(x.a||""),"https://search.maven.org/artifact/"+enc(x.g||"")+"/"+enc(x.a||""),"Maven artifact "+(x.latestVersion||""),"maven","package",{version:x.latestVersion,group:x.g,artifact:x.a})).filter(Boolean);
  },
  async dockerhub(q,n) {
    const d=await getJson("https://hub.docker.com/v2/search/repositories/?query="+enc(q)+"&page_size="+n);
    return (d.results||[]).map(x=>item(x.repo_name,"https://hub.docker.com/r/"+x.repo_name,x.short_description,"dockerhub","container_image",{stars:x.star_count,pulls:x.pull_count})).filter(Boolean);
  },
  async google_books(q,n) {
    const d=await getJson("https://www.googleapis.com/books/v1/volumes?q="+enc(q)+"&maxResults="+Math.min(40,n));
    return (d.items||[]).map(x=>item(x.volumeInfo?.title,x.volumeInfo?.infoLink,x.volumeInfo?.description,"google_books","book",{authors:x.volumeInfo?.authors,year:x.volumeInfo?.publishedDate})).filter(Boolean);
  },
  async semantic_scholar(q,n) {
    const d=await getJson("https://api.semanticscholar.org/graph/v1/paper/search?query="+enc(q)+"&limit="+n+"&fields=title,abstract,url,year,citationCount,openAccessPdf");
    return (d.data||[]).map(x=>item(x.title,x.url||x.openAccessPdf?.url,x.abstract,"semantic_scholar","academic",{year:x.year,citations:x.citationCount})).filter(Boolean);
  },
  async doaj(q,n) {
    const d=await getJson("https://doaj.org/api/search/articles/"+enc(q)+"?page=1&pageSize="+n);
    return (d.results||[]).map(x=>{
      const b=x.bibjson||{},link=b.link?.find(y=>y.type==="fulltext")?.url||b.link?.[0]?.url;
      return item(b.title,link,b.abstract,"doaj","academic",{year:b.year,authors:b.author?.map(a=>a.name)});
    }).filter(Boolean);
  },
  async gitlab(q,n) {
    const d=await getJson("https://gitlab.com/api/v4/projects?search="+enc(q)+"&simple=true&per_page="+n);
    return (Array.isArray(d)?d:[]).map(x=>item(x.path_with_namespace,x.web_url,x.description,"gitlab","repository",{stars:x.star_count,language:x.language})).filter(Boolean);
  },
  async crates(q,n) {
    const d=await getJson("https://crates.io/api/v1/crates?q="+enc(q)+"&per_page="+n);
    return (d.crates||[]).map(x=>item(x.name,"https://crates.io/crates/"+x.name,x.description,"crates_io","package",{downloads:x.downloads,version:x.max_version})).filter(Boolean);
  },
  async rubygems(q,n) {
    const d=await getJson("https://rubygems.org/api/v1/search.json?query="+enc(q));
    return (Array.isArray(d)?d:[]).slice(0,n).map(x=>item(x.name,"https://rubygems.org/gems/"+x.name,x.info,"rubygems","package",{downloads:x.downloads,version:x.version})).filter(Boolean);
  },
  async nuget(q,n) {
    const d=await getJson("https://azuresearch-usnc.nuget.org/query?q="+enc(q)+"&take="+n);
    return (d.data||[]).map(x=>item(x.id,"https://www.nuget.org/packages/"+enc(x.id),x.description,"nuget","package",{downloads:x.totalDownloads,version:x.version})).filter(Boolean);
  },
  async europe_pmc(q,n) {
    const d=await getJson("https://www.ebi.ac.uk/europepmc/webservices/rest/search?query="+enc(q)+"&format=json&pageSize="+n);
    return (d.resultList?.result||[]).map(x=>item(x.title,x.doi?"https://doi.org/"+x.doi:x.url,x.abstractText,"europe_pmc","academic",{year:x.firstPublicationDate,citations:x.citedByCount,authors:x.authorString})).filter(Boolean);
  },
  async openaire(q,n) {
    const d=await getJson("https://api.openaire.eu/search/publications?title="+enc(q)+"&format=json&size="+n);
    const rows=d.response?.results?.result||d.results?.result||[];
    return (Array.isArray(rows)?rows:[]).map(x=>{
      const metadata=x.metadata||{},title=metadata.title?.$||metadata.title||"";
      const url=metadata.relevantProject?.webresource?.url?.$||metadata.url?.$||"";
      return item(title,url,metadata.description?.$||"","openaire","academic",{year:metadata.date?.$});
    }).filter(Boolean);
  },
  async duckduckgo_html(q,n) {
    const html=await getText("https://html.duckduckgo.com/html/?q="+enc(q));
    const blocks=html.match(/<div[^>]*class=["'][^"']*result[^"']*["'][^>]*>[\\s\\S]*?<\\/div>/gi)||[];
    const results=[];
    for(const block of blocks){
      const a=block.match(/<a[^>]*class=["'][^"']*result__a[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\\s\\S]*?)<\\/a>/i);
      if(!a)continue;
      let href=a[1];try{const parsed=new URL(href,"https://duckduckgo.com");const target=parsed.searchParams.get("uddg");if(target)href=target;}catch{}
      const snippet=block.match(/class=["'][^"']*result__snippet[^"']*["'][^>]*>([\\s\\S]*?)<\\/[^>]+>/i);
      const result=item(clean(a[2]),href,snippet?clean(snippet[1]):"","duckduckgo","web");
      if(result)results.push(result);if(results.length>=n)break;
    }
    return results;
  },
  async mojeek(q,n) {
    const html=await getText("https://www.mojeek.com/search?q="+enc(q));
    const blocks=html.match(/<li[^>]*class=["'][^"']*result[^"']*["'][^>]*>[\\s\\S]*?<\\/li>/gi)||[];
    const results=[];
    for(const block of blocks){
      const a=block.match(/<h2[^>]*>\\s*<a[^>]*href=["']([^"']+)["'][^>]*>([\\s\\S]*?)<\\/a>/i);
      if(!a)continue;
      const snippet=block.match(/class=["'][^"']*\\bs\\b[^"']*["'][^>]*>([\\s\\S]*?)<\\/[^>]+>/i);
      const result=item(clean(a[2]),a[1],snippet?clean(snippet[1]):"","mojeek","web");
      if(result)results.push(result);if(results.length>=n)break;
    }
    return results;
  },
  async core(q,n) {
    const d=await getJson("https://api.core.ac.uk/v3/search/works?q="+enc(q)+"&limit="+n);
    return (d.results||[]).map(x=>item(x.title,x.downloadUrl||x.sourceUrl,x.abstract||"","core","academic_paper",{authors:(x.authors||[]).slice(0,5).map(a=>a.name),year:x.yearPublished})).filter(Boolean);
  },
  async paperity(q,n) {
    const html=await getText("https://paperity.org/search/?q="+enc(q));
    const blocks=html.match(/<[^>]+class=["'][^"']*paper-item[^"']*["'][^>]*>[\\s\\S]*?<\\/article>|<div[^>]+class=["'][^"']*paper-item[^"']*["'][^>]*>[\\s\\S]*?<\\/div>/gi)||[];
    const results=[];
    for(const block of blocks){
      const a=block.match(/<h[23][^>]*>\\s*<a[^>]*href=["']([^"']+)["'][^>]*>([\\s\\S]*?)<\\/a>/i);
      if(!a)continue;
      const result=item(clean(a[2]),new URL(a[1],"https://paperity.org").href,clean(block),"paperity","academic_paper");
      if(result)results.push(result);if(results.length>=n)break;
    }
    return results;
  },
  async base(q,n) {
    const html=await getText("https://www.base-search.net/Search/Results?lookfor="+enc(q)+"&type=all");
    const blocks=html.match(/<[^>]+class=["'][^"']*result-item[^"']*["'][^>]*>[\\s\\S]*?<\\/[^>]+>/gi)||[];
    const results=[];
    for(const block of blocks){
      const a=block.match(/<(?:h3|a)[^>]*>\\s*<a[^>]*href=["']([^"']+)["'][^>]*>([\\s\\S]*?)<\\/a>|<a[^>]*href=["']([^"']+)["'][^>]*class=["'][^"']*title[^"']*["'][^>]*>([\\s\\S]*?)<\\/a>/i);
      if(!a)continue;
      const href=a[1]||a[3],title=a[2]||a[4];
      const result=item(clean(title),new URL(href,"https://www.base-search.net").href,clean(block),"base","academic_paper");
      if(result)results.push(result);if(results.length>=n)break;
    }
    return results;
  },
  async mastodon(q,n) {
    const hosts=["mastodon.social","mstdn.social","fosstodon.org"];
    const attempts=await Promise.allSettled(hosts.map(host=>getJson("https://"+host+"/api/v2/search?q="+enc(q)+"&type=statuses&limit="+n,2500)));
    for(const attempt of attempts){if(attempt.status!=="fulfilled")continue;const results=(attempt.value.statuses||[]).map(s=>item(s.account?.display_name||s.account?.username,s.url,clean(s.content),"mastodon","social",{username:s.account?.username,followers:s.account?.followers_count})).filter(Boolean);if(results.length)return results;}
    return [];
  },
  async khanacademy(q,n) {
    const d=await getJson("https://www.khanacademy.org/api/internal/search/scratchpads?query="+enc(q)+"&limit="+n);
    return (d.scratchpads||[]).map(x=>item(x.title,new URL(x.url||"", "https://www.khanacademy.org").href,x.description,"khanacademy","education")).filter(Boolean);
  },
  async coursera_public(q,n) {
    const html=await getText("https://www.coursera.org/search?query="+enc(q));
    const blocks=html.match(/<[^>]+class=["'][^"']*card-container[^"']*["'][^>]*>[\\s\\S]*?<\\/[^>]+>/gi)||[];
    const results=[];
    for(const block of blocks){
      const a=block.match(/<a[^>]*href=["']([^"']*\\/learn\\/[^"']*)["'][^>]*>/i),title=block.match(/<h[23][^>]*>([\\s\\S]*?)<\\/h[23]>/i);
      if(!a||!title)continue;
      const result=item(clean(title[1]),new URL(a[1],"https://www.coursera.org").href,clean(block),"coursera","education");
      if(result)results.push(result);if(results.length>=n)break;
    }
    return results;
  },
  async edx_public(q,n) {
    const html=await getText("https://www.edx.org/search?q="+enc(q));
    const blocks=html.match(/<[^>]+class=["'][^"']*course-card[^"']*["'][^>]*>[\\s\\S]*?<\\/[^>]+>/gi)||[];
    const results=[];
    for(const block of blocks){
      const a=block.match(/<a[^>]*href=["']([^"']*\\/course\\/[^"']*)["'][^>]*>/i),title=block.match(/<h[23][^>]*>([\\s\\S]*?)<\\/h[23]>|class=["'][^"']*course-title[^"']*["'][^>]*>([\\s\\S]*?)<\\//i);
      if(!a||!title)continue;
      const result=item(clean(title[1]||title[2]),new URL(a[1],"https://www.edx.org").href,clean(block),"edx","education");
      if(result)results.push(result);if(results.length>=n)break;
    }
    return results;
  },
  async gdelt(q,n) {
    const d=await getJson("https://api.gdeltproject.org/api/v2/doc/doc?query="+enc(q)+"&mode=ArtList&format=json&maxrecords="+n);
    return (d.articles||[]).map(x=>item(x.title,x.url,x.seendate,"gdelt","news",{domain:x.domain,language:x.language})).filter(Boolean);
  },
  async reddit(q,n) {
    const d=await getJson("https://www.reddit.com/search.json?q="+enc(q)+"&limit="+n+"&sort=relevance");
    return (d.data?.children||[]).map(x=>item(x.data?.title,"https://www.reddit.com"+x.data?.permalink,x.data?.selftext,"reddit","social",{score:x.data?.score,subreddit:x.data?.subreddit})).filter(Boolean);
  },
  async lobsters(q,n) {
    const d=await getJson("https://lobste.rs/search.json?q="+enc(q));
    return (d||[]).slice(0,n).map(x=>item(x.title,x.url||"https://lobste.rs/s/"+x.short_id,x.description,"lobsters","social",{score:x.score})).filter(Boolean);
  }
};

function scoreResult(result, query) {
  const terms=clean(query.toLowerCase()).split(/\s+/).filter(Boolean);
  const title=result.title.toLowerCase(), snippet=result.snippet.toLowerCase();
  const titleHits=terms.filter(t=>title.includes(t)).length;
  const bodyHits=terms.filter(t=>snippet.includes(t)).length;
  return (titleHits*3+bodyHits)+(result.metadata?.score||0)*0.001;
}
export async function search(query, type="all", limit=20) {
  const selected=type==="all"?Object.keys(providers):(SOURCES[type]||SOURCES.general);
  const perSource=Math.min(10,Math.max(3,limit));
  const settled=await Promise.allSettled(selected.map(name=>providers[name](query,perSource)));
  const combined=[];
  for(let i=0;i<settled.length;i++) if(settled[i].status==="fulfilled") combined.push(...settled[i].value);
  const unique=new Map();
  for(const result of combined) {
    const key=result.url.replace(/\/$/,"").toLowerCase();
    if(!unique.has(key)) unique.set(key,result);
  }
  return [...unique.values()].map(r=>({...r,_score:scoreResult(r,query)})).sort((a,b)=>b._score-a._score)
    .slice(0,limit).map(({_score,...r})=>r);
}
export async function autocomplete(query) {
  const jobs=[
    getJson("https://en.wikipedia.org/w/api.php?action=opensearch&search="+enc(query)+"&limit=6&namespace=0&format=json&origin=*").then(d=>(d[1]||[])),
    getJson("https://api.duckduckgo.com/ac/?q="+enc(query)+"&type=list").then(d=>(d||[]).map(x=>x.phrase))
  ];
  const settled=await Promise.allSettled(jobs), seen=new Set(), suggestions=[];
  for(const result of settled) if(result.status==="fulfilled") for(const value of result.value) {
    const text=clean(value,160); const key=text.toLowerCase();
    if(text && !seen.has(key)) {seen.add(key);suggestions.push(text);}
  }
  return suggestions.slice(0,10);
}
