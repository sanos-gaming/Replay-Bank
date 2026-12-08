#!/usr/bin/env node

const fs = require("node:fs");
const path = require("node:path");
const { exit } = require("node:process");
const dir = path.join(__dirname, "format-data");

const sqlite3 = require('sqlite3').verbose();


function cleanName(name){
  if(!name) return
  return name.trim().split(",")[0].replace(" ","-").toLowerCase().replace("-resolute","").replace("-*","").replace("%","").replace("-totem","").replace(".","").replace("'","").replace(":","").replace("’","").replace("é","e").replace("é","e") //not the same é somehow
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
//Functions relating to filling a line of the sheet from nothing but the replay url

async function SingleReplayImport(url,db,toururl="",fetchid=-1,replace=false) {
  let format = url.replace("https://","").replace("replay.pokemonshowdown.com/","").replace("smogtours-","").replace("gold-","").replace("netbattle-","").replace("shoddy-","").replace("pokemononline-","").replace("pokemonshowdown-","").replace("china-","").split("-")[0]
  if (format=="ou") format="gen6ou"
  format = format.replace("bo3","")
  
  url="https://replay.pokemonshowdown.com/"+url.replace("https://","").replace("replay.pokemonshowdown.com/","")
  url = url.replace("?p2","").replace("#/","")
  let resp;
  try {
  resp = await fetch(url+".json");} catch(err){console.error("The URL that failed is "+url+", in the thread "+toururl+".","The error was "+err);return format}
  if (resp.status===404) return format
  const data = await resp.json()
  var log = data["log"].split("\n")

  let info1,info2,team1,team2,turnCount
  if (!log.includes("|clearpoke")){
      [info1,info2,team1,team2,turnCount]=getInfos(log,format)
      while (team1.length<6) team1.push("")
      while (team2.length<6) team2.push("")
  }
  else {
    team1 = log.filter(x=>x.includes("|poke|p1|")).map(x=>cleanName(x.split("|")[3])).map(x=>x.startsWith("arceus-")?"arceus":x)
    team2 = log.filter(x=>x.includes("|poke|p2|")).map(x=>cleanName(x.split("|")[3])).map(x=>x.startsWith("arceus-")?"arceus":x)
    while (team1.length<6){team1.push("")}
    while (team2.length<6){team2.push("")}
    [info1,info2,_,_,turnCount]=getInfos(log,format)
  }

  
  
  info1.player=data.players[0]
  info2.player=data.players[1]
  info1["style"]=StyleGuesser(team1,info1["moves"],format)
  info2["style"]=StyleGuesser(team2,info2["moves"],format)
  

  
  if (log.includes("|win|"+info2.player)){[team1,team2,info1,info2]=[team2,team1,info2,info1];url+="?p2"}
  
  var toInsert = [fetchid,url,format,team1.join("."),team2.join("."),JSON.stringify(info1),JSON.stringify(info2),data["uploadtime"],IsASample([team1,team2],format),turnCount]
  
  // console.log(`INSERT INTO `+format+" (fetchid,url,team1,team2,player1,player2,style1,style2,date,isASample) VALUE("+toInsert+");")
  debugger
  await db.serialize(() => {db.run("INSERT INTO replayData (fetchid,url,format,team1,team2,info1,info2,date,isASample,turnCount) VALUES (?,?,?,?,?,?,?,?,?,?);",toInsert,(err)=>{
  if (err?.code === "SQLITE_CONSTRAINT" && replace) {console.log("refreshing replay "+url);db.run("UPDATE replaydata SET fetchid=?, format=?, team1=?, team2=?, info1=?, info2=?, isASample=? WHERE url==?",[fetchid,format,team1.join("."),team2.join("."),JSON.stringify(info1),JSON.stringify(info2),IsASample([team1,team2],format),url])}})});
  
  return format
}

function getInfos(log,format){
  let out=[{},{}]
  for (var i=1;i<3;i++){
    let nicks = {}
    let detailChange={}
    log.filter(x=>x.includes("|switch|p"+i+"a: ")||x.includes("|drag|p"+i+"a: ")||x.includes("|switch|p"+i+"b: ")||x.includes("|drag|p"+i+"b: ")||x.includes("|replace|p"+i+"a:")||x.includes("|replace|p"+i+"b:"))
      .forEach(x=>{if(!out[i-1]["lead"]) out[i-1]["lead"]=cleanName(x.split("|")[3]); if (!nicks[x.split("|")[2].slice(5)]) nicks[x.split("|")[2].slice(5)]=cleanName(x.split("|")[3])})
    Object.entries(nicks).forEach(X=>{let x=X[1];let a=monsToUpdate.findIndex(y=>x.includes(y));if (a!=-1) {detailChange[monsToUpdate[a]]=x;nicks[X[0]]=monsToUpdate[a]}})
    
    let moves={}
    log.filter(x=>x.includes("|move|p"+i)&!x.includes("[zeffect]")&!x.includes("[from] ability")).forEach(x=>{
      let mon=nicks[x.slice(11).split("|")[0]]
      let move=x.split("|")[3].replace("Z-","")
      if (!moves[mon]) {moves[mon]=[[move,1]];return}
      let a=moves[mon].map(x=>x[0]).indexOf(move)
      if (a!=-1) moves[mon][a][1]+=1
      else  moves[mon].push([move,1])
    })
    if (moves["ditto"]) moves["ditto"]=[]
    out[i-1]["moves"]=moves
    
    let items={}

    // if (Object.values(nicks).includes("giratina-origin")) items["giratina-origin"] = "griseous-orb"
    if (Object.values(detailChange).includes("zacian-crowned")) items["zacian"] = "rusted-sword"
    if (Object.values(detailChange).includes("zamazenta-crowned")) items["zamazenta"] = "rusted-shield"
    if (Object.values(detailChange).some(x=>x.includes("silvally-"))) items["silvally"] = `${Object.values(detailChange).filter(x=>x.includes("silvally-"))[0].split("-")[1]}-memory`

    let trickVar = undefined
    log.forEach(x=>{
      var [nick, item] = [[], []]
      if (x.includes("[from] item:")){
        if (x.includes("|[of] p"+i)) {
          nick.push(x.split("|[of] p"+i)[1].slice(3).replace("|",""))
          item.push(cleanName(x.split("|")[4].slice(13)))
        }
        else if (!x.includes("|[of] p"+(i%2+1)) & x.split("|")[2].startsWith("p"+i)) {
          nick.push(x.split("|")[2].slice(5))
          item.push(cleanName(x.split("|")[4].slice(13)))
        }
      }
      else if (Array.from(["[from] move: Trick", "[from] move: Switcheroo"]).some(string=>x.includes(string))){
        if (!trickVar){
          trickVar = x
        }
        else {
          if (trickVar.startsWith("|-enditem|p"+i)){
            nick.push(trickVar.split("|")[2].slice(5))
            item.push(cleanName(trickVar.split("|")[3]))
          }
          else if (trickVar.startsWith("|-item|p"+i)){
            nick.push(trickVar.split("|")[2].slice(5))
            item.push(cleanName(x.split("|")[3]))
          }
          else if (trickVar.startsWith("|-item|p"+(i%2+1))){
            nick.push(x.split("|")[2].slice(5))
            item.push(cleanName(trickVar.split("|")[3]))
          }
          trickVar = undefined
        }
      }
      else if (x.includes("|-enditem|p"+i)) {
        nick.push(x.split("|")[2].slice(5))
        item.push(cleanName(x.split("|")[3]))
      }
      
      for (var j=0;j<nick.length;j++){
        if ((!items[nicks[nick[j]]]) & (nick[j] in nicks)){
          items[nicks[nick[j]]] = item[j]
        }
      }
    })
    //Everything should be covered, except the case of sticky barb from contact. Doable but annoying (if suddenly sticky barb look at last attack? but then stuff like skill swap... "if had item + item is sticky barb + nothing on opp team has sticky + last thing u hit has no item => that mon had barbs")

    log.forEach((x,index)=>{if ((x.includes("|detailschange|p"+i+"a: ")||x.includes("|detailschange|p"+i+"b: "))&!x.includes("Mimikyu-Busted")){
      detailChange[nicks[x.slice(20).split("|")[0]]]=cleanName(x.split("|")[3])
      if ((log[index+1].includes("|-mega")||log[index+1].includes("|-primal"))&log[index+1].split("|").length>=4) items[nicks[x.slice(20).split("|")[0]]] = "formItem:"+cleanName(log[index+1].split("|")[log[index+1].includes("|-mega")?4:3])
      if (log[index+1].includes("|-burst")&log[index+1].split("|").length==5) items[nicks[x.slice(20).split("|")[0]]] = "Zmove:"+cleanName(log[index+1].split("|")[4])
    }})
  
    if (log.some(line=>line.includes("|-zpower|"))){
      let index=log.findIndex(x=>x.startsWith("|-zpower|p"+i+"a:"))
      if (index!=-1) {
        var nick=log[index].slice(14)
        items[nicks[nick]]="Zmove:"+(moveToZ[log[index+1].split("|")[3]]||moveToZ[log[index+2].split("|")[3]])
      }
    }

    //In tiers with z moves check that something else used it. Will still miss ~50% of all in gen 7 ubers...
    if ((!format.includes("gen7") & !format.includes("nationnaldex"))||(!("arceus" in items) & (Object.values(items).some(x=>x.startsWith("Zmove:"))))){
      if (Object.values(detailChange).some(x=>x.includes("arceus-"))){
        switch (Object.values(detailChange).filter(x=>x.includes("arceus-"))[0].split("-")[1]){
          case "fighting":
            items["arceus"] = "fist-plate"
            break
          case "flying":
            items["arceus"] = "sky-plate"
            break
          case "poison":
            items["arceus"] = "toxic-plate"
            break
          case "ground":
            items["arceus"] = "earth-plate"
            break
          case "rock":
            items["arceus"] = "stone-plate"
            break
          case "bug":
            items["arceus"] = "insect-plate"
            break
          case "ghost":
            items["arceus"] = "spooky-plate"
            break
          case "steel":
            items["arceus"] = "iron-plate"
            break
          case "fire":
            items["arceus"] = "flame-plate"
            break
          case "water":
            items["arceus"] = "splash-plate"
            break
          case "grass":
            items["arceus"] = "meadow-plate"
            break
          case "electric":
            items["arceus"] = "zap-plate"
            break
          case "psychic":
            items["arceus"] = "mind-plate"
            break
          case "ice":
            items["arceus"] = "icicle-plate"
            break
          case "dragon":
            items["arceus"] = "draco-plate"
            break
          case "dark":
            items["arceus"] = "dread-plate"
            break
          case "fairy":
            items["arceus"] = "pixie-plate"
            break
        }
          
      }
    }

    out[i-1]["items"]=items
    out[i-1]["changes"]=detailChange

    let line=log.filter(x=>x.startsWith("|-terastallize|p"+i))[0]
    if (line) out[i-1]["tera"]=[nicks[line.split("|")[2].slice(5)],line.split("|")[3]]
    out.push(Object.values(nicks))
    debugger
  }
  out.push(+log.filter(x=>x.includes("|turn|")).at(-1).split("|")[2])
  return out
}

//test
// const db=new sqlite3.Database('./data.db', sqlite3.OPEN_READWRITE)
// SingleReplayImport("https://replay.pokemonshowdown.com/gen7hackmonscup-871241841?p2",db,undefined,undefined,false).then(()=>db.close())


function StyleGuesser(team,moves,format){
  if (format=="gen7ou"&((team.includes("tyranitar")&&team.includes("excadrill")) || team.includes("pelipper")|| team.includes("torkoal"))){return("Weather")}

  let values;
  try{
  values = fs.readFileSync('./format-data/'+format+'/styleScores.csv',{ encoding: 'utf8', flag: 'r' }).replace('"','').split("\r\n").splice(1).map(line=>line.split(","))}catch(err){warnOnce('There are no style ratings for '+format); return ""}

  //create an array of dictionnaries, where the keys are the pokemon's name
  var StyleScores=[{},{},{}]
  values.forEach(line=>{
    for (var j=0;j<3;j++){StyleScores[j][line[0]]=line[j+1]}
  })
  //calculate the score of the team
  var score = [0,0,0]
  for (var i = 0; i<6;i++){
    var mon=team[i].replace("-east","")
    if (Object.keys(StyleScores[0]).includes(mon+". ")){
      let movesToSearch = []
      Object.keys(StyleScores[0]).forEach(mons=>{if (mons.includes(mon)){movesToSearch.push(mons.split(".").splice(1).map(x=>cleanName(x)))}})
      let overlap=[]
      if(moves[mon]) overlap = movesToSearch.filter(moveList=>moveList.every(move=>cleanName(moves[mon].map(x=>x[0])[0]).includes(move)))
      mon+=". " + (overlap.length>0?overlap.at(-1).join(". "):"")
    }
    for (j=0;j<3;j++){
      score[j]+=(2**StyleScores[j][mon]||0)
    }
  }
  var names = ["Offence","Hyper Offence", "Defence"]
  
  //check if two styles are close in score
  let a = 1/closeness(score)
  if (a>=4){var modscore=[...score];modscore[maxes(score)[1]]=0;//debugger;
  return (names[maxes(score)[1]]+"/"+names[maxes(modscore)[1]])}
  
  return (names[maxes(score)[1]])
}

//takes 2 teams and checks if either of them has at least 5 mons in common with the teams on the sample sheet.
function IsASample(teams,format){
  let samples;
  try {
  samples = fs.readFileSync("./format-data/"+format+"/samples.csv",{ encoding: 'utf8', flag: 'r' }).split("\r\n").map(line=>line.split(","))} catch(err){warnOnce('There are no sample teams for '+format); return ""}
  // debugger
  for (var i=0;i<2;i++){
    if (samples.slice(0,samples.findIndex(item=>item.length==1&item[0]=="OLD")).some(s => s.filter(x=>teams[i].includes(x)).length>=5)){return "Yes"}
  }
  for (var i=0;i<2;i++){
    if (samples.some(s => s.filter(x=>teams[i].includes(x)).length>=5)){return "Yes (old)"}
  }  
  return "No"
}

function maxes(array){
  //returns a Int[2], 1st element is the max of the array and the 2nd is the 
  if (array.length==0){return -1}
  var argmax=0
  var max=array[0]
  for (var i=0;i<array.length;i++){
    if (array[i]>max) {[argmax,max]=[i,array[i]]}
  }
  return [max,argmax]
}

function closeness(array){
  var max=maxes(array)[0]
  var diff = Array(array.length)
  for (i=0;i<array.length;i++){diff[i]=(max-array[i])/max}
  var [min,argmin]=maxes(diff)
  for (i=0;i<array.length;i++){if (diff[i]<min && diff[i]>0){[min,argmin]=[diff[i],i]}}
  return min
}

////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
//Functions relating to extracting all the replay links posted in a smogon thread

async function getHTML(url) {
    const browser = await chromium.launch({executablePath: "C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe"});
    const page = await browser.newPage();

    await page.goto(url,{"timeout":30000});
    const html = await page.content();

    await browser.close();
    return html;
}

const { chromium } = require("playwright");

async function SmogThreadImport(url1,tourName,tourRound) {
  const db=new sqlite3.Database('./data.db', sqlite3.OPEN_READWRITE)
  let id=-1
  let LinkList
  if (RegExp('(?:#)?post-[0-9]*\/$').test(url1)){
    url1=url1.slice(0, -1)
    let post=url1.split("/").at(-1).split("#").at(-1)
    url1=url1.replace("smogon.com","").replace("www.","").replace("https://","").replace("http://","")
    var url="https://www.smogon.com"+url1
    id= await addToThreadDB(url,tourName,tourRound,db)
    var html = await getHTML(url)
    if (html.includes('<title>Oops! We ran into some problems. | Smogon Forums</title>')) {console.error("The thread "+url+" was not found.");return}
    if (html.includes('<div class="blockMessage blockMessage--error blockMessage--iconic">\n		You must be logged-in to do that.\n	</div>')) {console.error("Log in required...");return}
    LinkList = ReplayFinderFromHTML(html.split('data-content="'+post+'"')[1].split("</article>")[0])
  }
  else{
    url1=url1.replace("smogon.com","").replace("www.","").replace("https://","").replace("http://","").replace(/page-\d+\/?$/, "")

    var page=1
    var DomainLink = url1+"page-"
    var baseurl=DomainLink+String(page)
    var url="https://www.smogon.com"+baseurl
    id= await addToThreadDB(url,tourName,tourRound,db)
    var html = await getHTML(url)
    if (html.includes('<title>Oops! We ran into some problems. | Smogon Forums</title>')) {console.error("The thread "+url+" was not found.");return}
    if (html.includes('<div class="blockMessage blockMessage--error blockMessage--iconic">\n		You must be logged-in to do that.\n	</div>')) {console.error("Log in required...");return}
    LinkList = ReplayFinderFromHTML(html)
    while(html.includes(DomainLink+String(page+1))){
      page+=1
      console.log("Page "+String(page)+" exists!")
      baseurl=DomainLink+String(page)
      url="https://www.smogon.com"+baseurl
      var html = await getHTML(url)
      if (html.includes('<title>Oops! We ran into some problems. | Smogon Forums</title>')) {console.error("The thread "+url+" was not found.");return}
      if (html.includes('<div class="blockMessage blockMessage--error blockMessage--iconic">\n		You must be logged-in to do that.\n	</div>')) {console.error("Log in required...");return}
      // debugger
      LinkList = new Set([...LinkList, ...ReplayFinderFromHTML(html)])
  }}
  debugger
  var formats=[]
  if (LinkList.size===0) console.error(`No replays were found in this thread. The fetched HTML contains ${html.length} characters.`)
  console.log("About to import "+LinkList.size+" replays")
  for (const x of LinkList){try { formats.push(await SingleReplayImport(x,db,"https://www.smogon.com"+url1,id, true))}catch(err){console.error("Failed for "+x+" from https://www.smogon.com"+url1,err)}}
  db.close()
  formats = [...new Set(formats)]
  debugger
  for (var i=0;i<formats.length;i++) await exportData(formats[i])
  
  return LinkList.length
}
function addToThreadDB(url,tourName,tourRound,db){
  return new Promise((resolve,reject)=>{ db.serialize(()=>
    db.run('INSERT OR IGNORE INTO fetchedThreads (url,threadName,threadRound) VALUES ("'+url+'","'+tourName+'","'+tourRound+'")',
      function (err) {
        if (err) return reject(err);
        if (this.changes >0) resolve(this.lastID);
        db.get(
                'SELECT id FROM fetchedThreads WHERE url ="'+url+'"', 
                (err, row) => {
                  if (err) reject(err);
                  else resolve(row.id);})})
  ) })
}
function ReplayFinderFromHTML(html){
  var LinkList=new Set([])
  html=html.replaceAll('href="http://replay.pokemonshowdown.com/','href="https://replay.pokemonshowdown.com/')
  while (html.includes('href="https://replay.pokemonshowdown.com/')){
    html=html.slice(html.indexOf('href="https://replay.pokemonshowdown.com/')+6)
    var replayLink = html.slice(0,html.indexOf('"'))
    LinkList.add(replayLink)
  }
  return(LinkList)
}

async function exportData(format){
  console.log("Exporting data from the format "+format)
  const db=new sqlite3.Database('./data.db', sqlite3.OPEN_READONLY)
  await fs.mkdir(path.join(dir,format),{ recursive: true },(err)=>{if(err) {console.error("Folder creation for "+format+" failed");return}})
  db.all('SELECT replayData.*, t.url AS threadURL,t.threadName,t.threadRound FROM replayData JOIN fetchedThreads AS t ON fetchid=t.id WHERE format=="'+format+'" ORDER BY date DESC ',(err,rows)=>{
    if (err) {console.error(err.message);return}
    else {
      fs.writeFile(path.join(path.join(dir,format),'data.json'),JSON.stringify(rows), err => {if (err) {console.error(err);}})
      }
  })
  const formatList = await fs.readFileSync(path.join(dir,"format-list.txt"),{ encoding: 'utf8', flag: 'r' })
  if (!formatList.includes(format)) await fs.writeFileSync(path.join(dir,"format-list.txt"),formatList+","+format)
  db.close()
} 



////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////
//Test functions

// url="https://www.smogon.com/forums/threads/ancient-lower-tiers-premier-league-iv-replays.3776296/"
// SmogThreadImport(url,"ALTPL IV","")

// url="https://replay.pokemonshowdown.com/gen7ou-2000365211#/" //deleted replay
// url="https://replay.pokemonshowdown.com/smogtours-gen3ou-56583"


const warnedMessages = new Set();

function warnOnce(message) {
    if (!warnedMessages.has(message)) {
        console.warn(message);
        warnedMessages.add(message);
    }

}

// useCSVFile()
async function useCSVFile(){
  const csv = await fs.readFileSync(path.join(__dirname, "listToImport.txt"),{ encoding: 'utf8', flag: 'r' }).split("\n").map(line=>line.replace("\r","").split(",")).filter(x=>x.length==3||x.length==2)
  for (infos of csv){
    console.log("Importing thread : "+infos[0])
    await SmogThreadImport(infos[0]+(infos[0].endsWith("/")?"":"/"),infos[1],infos[2]||"")
  }

}

let moveToZ
createZmoveDic()//.then(()=>useCSVFile())
async function createZmoveDic(){
  moveToZ={}
  let zmoveDic={
  "Fighting":"fightiniumz",
  "Flying":"flyiniumz",
  "Fire":"firiumz",
  "Electric":"electriumz",
  "Fairy":"fairiumz",
  "Dark":"darkiniumz",
  "Ice":"iciumz",
  "Psychic":"psychiumz"
  }
  let text = await fs.readFileSync("./moves.ts",{ encoding: 'utf8', flag: 'r' })
  text.split(`\n},\r\n`).filter(x=>x.includes("isZ")||x.includes('category: "Status",')).forEach(move=>{
    let moveName=move.split("\n").filter(x=>x.includes("name: "))[0].split('"')[1]
    if (move.includes("isZ: ")) moveToZ[moveName]=move.split("\n").filter(x=>x.includes("isZ: "))[0].split('"')[1]
    else {
      let type=move.split("\n").filter(x=>x.includes("\ttype: "))[0].split('"')[1]
      moveToZ["Z-"+moveName]=zmoveDic[type]?zmoveDic[type]:(type.toLowerCase())+"iumz"
    }
  })
  Object.keys(moveToZ).forEach(x=>{if (!moveToZ[x].includes("-")) moveToZ[x]=moveToZ[x].slice(0,-1)+"-z"})
}

let monsToUpdate=["arceus","silvally","zacian","zamazenta","urshifu"]


refreshData()
async function refreshData(){
  const { promisify } = require('util');
  const db=new sqlite3.Database('./data.db', sqlite3.OPEN_READWRITE)
  const dbAll = promisify(db.all).bind(db);
  a = 'SELECT url,fetchid FROM replayData WHERE format LIKE "%bo%" or format="china"'
  // Array.from(["flab"]).forEach(mon => a +=` OR team1 LIKE "%${mon}%" OR team2 LIKE "%${mon}%"`)
  // Array.from(["trick","switcheroo","sticky barb"]).forEach(thing => a +=` OR info1 LIKE "%${thing}%" OR info2 LIKE "%${thing}%"`)
  const rows= await dbAll(a)
  console.log(`Redoing ${rows.length} replays`)
  
  const total = rows.length;
  for (let i = 0; i < total; i++) {
    row = rows[i]
    await SingleReplayImport(row.url,db,undefined,row.fetchid,true)

    if ((i + 1) % 100 === 0 || i + 1 === total) {
        const progress = ((i + 1) / total * 100).toFixed(1);
        console.log(`[PROGRESS] ${i + 1}/${total} (${progress}%)`);
    }
}
  redoJSONFiles()
}

// redoJSONFiles()
async function redoJSONFiles(){
  const { promisify } = require('util');
  const db=new sqlite3.Database('./data.db', sqlite3.OPEN_READWRITE)
  const dbAll = promisify(db.all).bind(db);
  const rows= await dbAll('SELECT DISTINCT format FROM replayData')
  Object.values(rows).forEach(x=>exportData(x.format))
}
