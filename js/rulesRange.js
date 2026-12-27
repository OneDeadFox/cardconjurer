(function () {
	'use strict';
	var selectedRangeId='',selectedModuleId='',rangeCounter=0,moduleCounter=0;
	function clone(value){return JSON.parse(JSON.stringify(value));}
	function nextId(prefix,counter){return prefix+'-'+Date.now().toString(36)+'-'+counter.toString(36);}
	function nextRangeId(){rangeCounter++;return nextId('rules-range',rangeCounter);}
	function nextModuleId(){moduleCounter++;return nextId('rules-module',moduleCounter);}
	function normalizeModule(module,index){module.id=String(module.id||nextModuleId());module.name=String(module.name||'Module '+((index||0)+1));module.sizing=module.sizing==='fixed'?'fixed':'flex';module.size=Math.max(1,Number(module.size)||(module.sizing==='fixed'?80:1));module.minSize=Number.isFinite(module.minSize)?Math.max(0,module.minSize):undefined;module.maxSize=Number.isFinite(module.maxSize)?Math.max(module.minSize||0,module.maxSize):undefined;module.elements=Array.isArray(module.elements)?module.elements:[];return module;}
	function normalizeRange(range,index){range.id=String(range.id||nextRangeId());range.name=String(range.name||'Rules Range '+((index||0)+1));range.direction=range.direction==='horizontal'?'horizontal':'vertical';range.rotation=Number(range.rotation)||0;range.autoSizeModules=range.autoSizeModules===true;range.uniformTextSize=range.uniformTextSize===true;range.maxFontReduction=Number.isFinite(range.maxFontReduction)?Math.max(0,range.maxFontReduction):undefined;range.bounds=range.bounds||{x:.12,y:.55,width:.76,height:.3};range.bounds.x=Number(range.bounds.x)||0;range.bounds.y=Number(range.bounds.y)||0;range.bounds.width=Math.max(10/Math.max(Number(card.width)||1,1),Number(range.bounds.width)||.76);range.bounds.height=Math.max(10/Math.max(Number(card.height)||1,1),Number(range.bounds.height)||.3);range.modules=Array.isArray(range.modules)?range.modules:[];range.modules.forEach(normalizeModule);return range;}
	function takePointFields(){
		var text=card.text||{},entries=Object.entries(text);
		var prototype=entries.find(([key,field])=>!field.hidden&&(key==='prototype'||field.sectionField==='prototype'||/^takepoint$/i.test(String(field.csvFieldLabel||field.name||'').replace(/[^a-z0-9]/gi,'')))&&/^\s*Take Point\b/i.test(String(field.text||'')));
		if(!prototype)return [];
		var section=(card.frames||[]).find(frame=>frame.sectionModule&&'prototype-'+frame.sectionModule.partId===prototype[0]);
		var mainKey=section?.sectionModule?.mainKey||(text.rules&&!text.rules.hidden?'rules':'rules2');
		return text[mainKey]&&!text[mainKey].hidden?[{key:prototype[0],field:prototype[1]},{key:mainKey,field:text[mainKey]}]:[];
	}
	function takePointRange(range,pair=takePointFields()){
		return pair.length===2&&pair.every(item=>range.modules.some(module=>module.elements.some(entry=>entry.kind==='text'&&!entry.layoutOnly&&entry.key===item.key)));
	}
	// Migrate the original Take Point template at runtime. Its two rules
	// fields were independent fixed rectangles and could only shrink text.
	// Only recognize the Prototype-derived Take Point layout, never ordinary
	// Prototype cards or arbitrary custom ranges.
	function keepTakePointInsideModules(range,pair){
		if(!range.takePointResponsiveLayout||range.kind==='rules-section')return false;
		var changed=false,totalWidth=range.bounds.width*card.width;
		for(var index=0;index<pair.length;index++){
			var item=pair[index],module=range.modules.find(m=>m.elements.some(e=>e.kind==='text'&&!e.layoutOnly&&e.key===item.key));
			var entry=module?.elements.find(e=>e.kind==='text'&&e.key===item.key);
			if(!entry?.offset)continue;
			// The range owns these body fields; stale frame anchors can remap them
			// a second time after a responsive resize.
			for(var prop of ['frameAnchor','rangeClip'])if(item.field[prop]){delete item.field[prop];changed=true;}
			var x=Math.max(card.width*.008,Number(entry.offset.x)||0);
			var width=Math.max(1,Math.min(Number(entry.offset.width)||totalWidth,totalWidth-x-card.width*.008));
			// Recompute both insets on every variant switch, including saved ranges
			// that already carry the full reminder's larger offsets.
			var reminder=String(item.field.text||'').replace(/\{[^}]*\}/g,'').trim();
			var compact=index===0 && /^take\s+point\b/i.test(reminder) && reminder.length<=85;
			var y=compact?card.height*.010:Math.max(index===0?card.height*.018:card.height*.003,Number(entry.offset.y)||0);
			var bottom=compact?card.height*.012:Math.max(index===0?card.height*.022:card.height*.004,Number(entry.fitHeight)||0);
			if(entry.offset.x!==x||entry.offset.width!==width||entry.offset.y!==y||entry.fitHeight!==bottom){Object.assign(entry.offset,{x:x,y:y,width:width});entry.fitHeight=bottom;changed=true;}
			if(index===0){
				var background=module.elements.find(e=>e.kind==='frame'&&e.layoutOnly&&e.relative&&/\bprototype\s+rules\b/i.test(elementTarget(e)?.name||''));
				var frame=background&&elementTarget(background);
				if(frame&&frame.imageFit!=='stretch'){frame.imageFit='stretch';changed=true;}
			}
		}
		return changed;
	}
	function ensureTakePointResponsiveRange(){
		var pair=takePointFields();if(pair.length!==2)return false;
		var existing=ranges().find(range=>takePointRange(range,pair));
		if(existing){
			if(existing.kind==='rules-section'||(existing.id!=='take-point-responsive-range'&&!existing.takePointResponsiveLayout))return false;
			var upper=existing.modules.find(module=>module.elements.some(entry=>entry.kind==='text'&&entry.key===pair[0].key));
			if(!upper)return false;
			// Older responsive template had a hard maximum equal to its original
			// height. Treat it as a preferred size, not as a growth ceiling.
			var changed=false;
			if(Number.isFinite(upper.maxSize)&&Number.isFinite(upper.preferredSize)&&Math.abs(upper.maxSize-upper.preferredSize)<.05){
				delete upper.maxSize;changed=true;
			}
			if(!existing.takePointResponsiveLayout){existing.takePointResponsiveLayout=true;changed=true;}
			if(!existing.autoSizeModules){existing.autoSizeModules=true;changed=true;}
			return keepTakePointInsideModules(existing,pair)||changed;
		}
		if(card.version!=='prototype'||pair[0].key!=='prototype'||!['rules','rules2'].includes(pair[1].key)||!card.text?.pt2)return false;
		if(ranges().some(range=>range.modules.some(module=>module.elements.some(entry=>entry.kind==='text'&&[pair[0].key,pair[1].key,'pt2'].includes(entry.key)))))return false;
		var prototypeFrames=(card.frames||[]).filter(frame=>!frame.hidden&&/\bprototype\s+rules\b/i.test(frame.name||''));
		var ptFrames=(card.frames||[]).filter(frame=>!frame.hidden&&/\bprototype\s+(?:p\/?t|power\s*\/?\s*toughness)\b/i.test(frame.name||''));
		if(prototypeFrames.length!==1||ptFrames.length!==1)return false;
		var prototype=pair[0].field,main=pair[1].field,pt=card.text.pt2;
		// Preserve the authored template's combined outer rules area, text
		// insets, split boundary and P/T offsets. Scale from the legacy
		// native frame insets rather than guessing from text lengths.
		var box={x:100/1500,y:prototype.y-21/2100,width:1300/1500,height:0};
		var split=main.y-7/2100,bottom=main.y+main.height;
		box.height=bottom-box.y;
		var upperBox={x:box.x,y:box.y,width:box.width,height:split-box.y},lowerBox={x:box.x,y:split,width:box.width,height:bottom-split};
		if(![box.height,upperBox.height,lowerBox.height,prototype.width,main.width].every(value=>Number.isFinite(value)&&value>0))return false;
		var upperHeight=upperBox.height*card.height;
		var frameEntry=(frame,anchor)=>{
			if(!frame.designLayerId&&typeof ensureDesignLayerId==='function')ensureDesignLayerId(frame);
			if(!frame.designLayerId)return null;
			frame.bounds=frame.bounds||{x:0,y:0,width:1,height:1};
			return anchor?{kind:'frame',key:frame.designLayerId,anchor:anchor,offset:offsetBounds(frame.bounds,upperBox,anchor),layoutOnly:true}:
				{kind:'frame',key:frame.designLayerId,relative:relativeBounds(frame.bounds,upperBox),layoutOnly:true};
		};
		var background=frameEntry(prototypeFrames[0]),anchor={x:'left',y:'bottom'},badge=frameEntry(ptFrames[0],anchor);
		if(!background||!badge)return false;
		var textEntry=(key,field,container)=>({kind:'text',key:key,offset:offsetBounds(field,container),fitHeight:Math.max(0,(container.y+container.height-field.y-field.height)*card.height)});
		var range={id:'take-point-responsive-range',name:'Take Point + Rules',direction:'vertical',rotation:0,bounds:box,autoSizeModules:true,uniformTextSize:true,takePointResponsiveLayout:true,modules:[
			{id:'take-point-upper',name:'Take Point',sizing:'flex',size:1,minSize:Math.min(upperHeight,186*card.height/2814),preferredSize:upperHeight,elements:[textEntry(pair[0].key,prototype,upperBox),background,badge,{kind:'text',key:'pt2',anchor:anchor,offset:offsetBounds(pt,upperBox,anchor),layoutOnly:true}]},
			{id:'take-point-lower',name:'Rules Text',sizing:'flex',size:1,minSize:30*card.height/2814,elements:[textEntry(pair[1].key,main,lowerBox)]}
		]};
		card.rulesRanges.push(normalizeRange(range,card.rulesRanges.length));keepTakePointInsideModules(range,pair);return true;
	}
	function baseFontPixels(field){return Math.max(1,Math.round((Number(field.size)||.038)*card.height)+(parseInt(field.fontSize||'0',10)||0));}
	function ranges(){if(!window.card)return[];card.rulesRanges=Array.isArray(card.rulesRanges)?card.rulesRanges:[];card.rulesRanges.forEach(normalizeRange);var point=takePointFields();if(point.length===2)card.rulesRanges.forEach(range=>{if(takePointRange(range,point))range.uniformTextSize=true;});if(card.version==='classRange')card.rulesRanges.forEach(function(range){if(!range.id.startsWith('class-rules-'))return;range.modules.forEach(function(module){module.elements.forEach(function(entry){if(entry.kind!=='text'||entry.collisionGroup)return;var name=card.text?.[entry.key]?.name||'';if(/\d+ - Cost(?: Copy)*$/.test(name)||/\d+ - Name(?: Copy)*$/.test(name)){entry.collisionGroup='class-header';entry.collisionRole=name.includes(' - Cost')?'cost':'name';}});});});return card.rulesRanges;}
	function selected(){var list=ranges(),match=list.find(function(range){return range.id===selectedRangeId;});if(!match&&list.length){match=list[0];selectedRangeId=match.id;}return match||null;}
	function selectedModule(){var range=selected();if(!range)return null;var match=range.modules.find(function(module){return module.id===selectedModuleId;});if(!match&&range.modules.length){match=range.modules[0];selectedModuleId=match.id;}return match||null;}
	function status(message,error){var element=document.querySelector('#rules-range-status');if(element){element.textContent=message;element.style.color=error?'#ff8f8f':'';}}
	function setInput(id,value){var input=document.querySelector('#'+id);if(input)input.value=value;}
	function pixelValue(value,dimension){return Math.round((Number(value)||0)*Math.max(Number(dimension)||1,1));}
	function snapshot(){return typeof createDesignStateSnapshot==='function'?createDesignStateSnapshot():null;}
	function commit(before,label){if(typeof commitDesignUndoSnapshot==='function')commitDesignUndoSnapshot(before,label);}
	function refreshModules(){var list=document.querySelector('#rules-range-module-list');if(!list)return;var range=selected(),modules=range?range.modules:[],module=selectedModule();list.innerHTML='';if(!modules.length){var empty=document.createElement('option');empty.value='';empty.textContent='No modules';list.appendChild(empty);list.disabled=true;selectedModuleId='';}else{list.disabled=false;modules.forEach(function(item){var option=document.createElement('option');option.value=item.id;option.textContent=item.name+' — '+(item.sizing==='fixed'?item.size+' px':'flex '+item.size);list.appendChild(option);});list.value=module.id;}['rules-range-module-name','rules-range-module-sizing','rules-range-module-size'].forEach(function(id){var input=document.querySelector('#'+id);if(input)input.disabled=!module;});setInput('rules-range-module-name',module?module.name:'');setInput('rules-range-module-sizing',module?module.sizing:'flex');setInput('rules-range-module-size',module?module.size:'');setInput('rules-range-module-min',module?.minSize??'');setInput('rules-range-module-max',module?.maxSize??'');var size=document.querySelector('#rules-range-module-size');if(size)size.placeholder=module&&module.sizing==='fixed'?'Pixels':'Flex weight';refreshElements();}
	function refreshInputs(){var range=selected(),disabled=!range;setInput('rules-range-max-font-reduction',range?.maxFontReduction??'');['rules-range-name','rules-range-x','rules-range-y','rules-range-width','rules-range-height','rules-range-auto-size','rules-range-uniform-text'].forEach(function(id){var input=document.querySelector('#'+id);if(input)input.disabled=disabled;});['rules-range-auto-size','rules-range-uniform-text'].forEach(function(id){var input=document.querySelector('#'+id);if(input)input.checked=!!range&&(id==='rules-range-auto-size'?range.autoSizeModules:range.uniformTextSize);});if(!range){setInput('rules-range-name','');['x','y','width','height'].forEach(function(key){setInput('rules-range-'+key,'');});refreshModules();status('No rules range selected.');return;}setInput('rules-range-name',range.name);setInput('rules-range-x',pixelValue(range.bounds.x,card.width));setInput('rules-range-y',pixelValue(range.bounds.y,card.height));setInput('rules-range-width',pixelValue(range.bounds.width,card.width));setInput('rules-range-height',pixelValue(range.bounds.height,card.height));refreshModules();status('Selected “'+range.name+'” with '+range.modules.length+' module'+(range.modules.length===1?'':'s')+'.'+(range.fitOverflow?' Text cannot fit within the font/height limits. Enlarge the range, relax its limits or shorten the text.':''),range.fitOverflow);}
	function refresh(){var list=document.querySelector('#rules-range-list');if(!list)return;var current=selected();list.innerHTML='';if(!ranges().length){var empty=document.createElement('option');empty.value='';empty.textContent='No rules ranges';list.appendChild(empty);list.disabled=true;selectedRangeId='';}else{list.disabled=false;ranges().forEach(function(range){var option=document.createElement('option');option.value=range.id;option.textContent=range.name;list.appendChild(option);});list.value=current.id;}refreshInputs();window.ClassLevels?.refresh();if(typeof drawCard==='function')drawCard();}
	function add(bounds){if(!window.card)return;var before=snapshot(),index=ranges().length,range=normalizeRange({id:nextRangeId(),name:'Rules Range '+(index+1),direction:'vertical',bounds:bounds||{x:.12,y:.55,width:.76,height:.3},modules:[]},index);ranges().push(range);selectedRangeId=range.id;selectedModuleId='';refresh();commit(before,'Add rules range');}
	function remove(id,ask){var range=id?ranges().find(function(item){return item.id===id;}):selected();if(!range||(ask!==false&&!confirm('Remove the rules range “'+range.name+'”? Its modules and duplicated elements will also be removed.')))return false;var before=snapshot(),removedModules=range.modules.slice();card.rulesRanges=ranges().filter(function(item){return item.id!==range.id;});removeOwnedElements(removedModules);removedModules.forEach(function(module){module.elements.forEach(function(entry){if(entry.kind==='text'&&!allAttachments().some(function(other){return other.kind==='text'&&other.key===entry.key;})){var field=elementTarget(entry);if(field){field.rangeFontReduction=0;field.rangeUniformTextSize=false;}}});});selectedRangeId=card.rulesRanges.length?card.rulesRanges[0].id:'';selectedModuleId='';refresh();commit(before,'Remove rules range');return true;}
	function removeSelected(){return remove('',true);}
	function select(id){if(ranges().some(function(range){return range.id===id;})){selectedRangeId=id;selectedModuleId='';}refresh();}
	function renameSelected(value){var range=selected(),next=String(value||'').trim();if(!range||!next||next===range.name)return;var before=snapshot();range.name=next;refresh();commit(before,'Rename rules range');}
	function updateOptions(){var range=selected();if(!range)return;var before=snapshot();range.autoSizeModules=!!document.querySelector('#rules-range-auto-size')?.checked;range.uniformTextSize=!!document.querySelector('#rules-range-uniform-text')?.checked;var limit=document.querySelector('#rules-range-max-font-reduction');if(limit)range.maxFontReduction=limit.value.trim()===''?undefined:Math.max(0,Math.abs(Number(limit.value)||0));syncElements();refresh();commit(before,'Change rules range text sizing');}
	function numberInput(id,fallback){var value=Number(document.querySelector('#'+id)?.value);return Number.isFinite(value)?value:fallback;}
	function updateBounds(){var range=selected();if(!range)return;var before=snapshot(),width=Math.max(Number(card.width)||1,1),height=Math.max(Number(card.height)||1,1);range.bounds.x=numberInput('rules-range-x',range.bounds.x*width)/width;range.bounds.y=numberInput('rules-range-y',range.bounds.y*height)/height;range.bounds.width=Math.max(10,numberInput('rules-range-width',range.bounds.width*width))/width;range.bounds.height=Math.max(10,numberInput('rules-range-height',range.bounds.height*height))/height;syncElements();refreshInputs();if(typeof drawCard==='function')drawCard();commit(before,'Resize rules range');}
	function addModule(){var range=selected();if(!range)return;if(window.ClassLevels?.isRange(range))return ClassLevels.add();var before=snapshot(),module=normalizeModule({name:'Module '+(range.modules.length+1),sizing:'flex',size:1,elements:[]},range.modules.length);range.modules.push(module);selectedModuleId=module.id;syncElements();refresh();commit(before,'Add rules module');}
	async function duplicateSelectedModule(){
		var range=selected(),source=selectedModule();if(!range||!source)return;
		if(window.ClassLevels?.isRange(range))return ClassLevels.add(true);
		var before=snapshot(),copy=clone(source);copy.id=nextModuleId();copy.name=source.name+' Copy';copy.elements=[];
		range.modules.splice(range.modules.indexOf(source)+1,0,copy);selectedModuleId=copy.id;
		for(const original of source.elements){
			var target=elementTarget(original);if(!target)continue;
			var entry=clone(original);
			if(original.kind==='text'){
				var name=(target.name||'Text')+' Copy',key=customTemplateFieldKey(name,'custom-text',Object.keys(card.text||{})),definition={};
				definition[key]=clone(target);definition[key].name=name;definition[key].csvFieldLabel=name;definition[key].customField=true;
				loadTextOptions(definition,false);entry.key=key;
			}else{
				var frame=typeof cloneDesignFrameDefinition==='function'?cloneDesignFrameDefinition(target):clone(target);
				frame.name=(frame.name||'Image')+' Copy';frame.csvFieldLabel=frame.name;frame.designCreated=true;frame.customField=true;
				frame.csvImageFieldKey=customTemplateFieldKey(frame.name,'custom-image',(card.frames||[]).map(function(item){return item.csvImageFieldKey||'';}));
				delete frame.designLayerId;delete frame.editorDefaults;ensureDesignLayerId(frame);
				card.frames.unshift(frame);await addFrame([],frame);entry.key=frame.designLayerId;
			}
			entry.owned=true;
			copy.elements.push(entry);
		}
		syncElements();refresh();commit(before,'Duplicate rules module');
		var nameInput=document.querySelector('#rules-range-module-name');nameInput?.focus();nameInput?.select();
	}
	function removeSelectedModule(){
		var range=selected(),module=selectedModule();if(!range||!module)return;
		if(window.ClassLevels?.isRange(range))return ClassLevels.remove(module.id);
		var before=snapshot(),index=range.modules.indexOf(module);
		range.modules.splice(index,1);
		removeOwnedElements([module]);
		selectedModuleId=range.modules[Math.min(index,range.modules.length-1)]?.id||'';
		syncElements();refresh();commit(before,'Remove rules module');
	}
	function removeModuleElement(moduleId,index){var range=ranges().find(function(item){return item.modules.some(function(module){return module.id===moduleId;});}),module=range?.modules.find(function(item){return item.id===moduleId;});if(!module||!module.elements[index])return false;var before=snapshot(),entry=module.elements.splice(index,1)[0];if(entry.owned)removeOwnedElements([{elements:[entry]}]);if(entry.kind==='text'&&!allAttachments().some(function(other){return other.kind==='text'&&other.key===entry.key;})){var field=elementTarget(entry);if(field){field.rangeFontReduction=0;field.rangeUniformTextSize=false;}}syncElements();refresh();commit(before,'Remove module element');return true;}
	function removeOwnedElements(modules){
		var removedText=false,removedFrames=false;
		modules.flatMap(function(module){return module.elements;}).filter(function(entry){return entry.owned;}).forEach(function(entry){
			if(allAttachments().some(function(other){return other.kind===entry.kind&&other.key===entry.key;}))return;
			if(entry.kind==='text'){
				if(card.text?.[entry.key]){delete card.text[entry.key];removedText=true;}
			}else{
				var frame=elementTarget(entry),frameIndex=card.frames.indexOf(frame);
				if(frameIndex>=0){card.frames.splice(frameIndex,1);document.querySelector('#frame-list')?.children[frameIndex]?.remove();if(typeof selectedFrame!=='undefined'&&selectedFrame===frame)selectedFrame=null;removedFrames=true;}
			}
		});
		if(removedText){
			if(Object.keys(card.text).length)loadTextOptions(card.text,true);
			else {var list=document.querySelector('#text-options');if(list)list.innerHTML='';if(typeof drawText==='function')drawText();}
		}
		if(removedFrames&&typeof drawFrames==='function')drawFrames();
	}
	function selectModule(id){var range=selected();if(range&&range.modules.some(function(module){return module.id===id;}))selectedModuleId=id;refreshModules();}
	function updateModule(){var module=selectedModule();if(!module)return;var before=snapshot(),name=document.querySelector('#rules-range-module-name')?.value.trim(),sizing=document.querySelector('#rules-range-module-sizing')?.value,size=Number(document.querySelector('#rules-range-module-size')?.value),nextSizing=sizing==='fixed'?'fixed':'flex';if(name)module.name=name;if(nextSizing!==module.sizing)size=nextSizing==='fixed'?80:1;module.sizing=nextSizing;module.size=Math.max(1,Number.isFinite(size)?size:module.size);['min','max'].forEach(function(key){var input=document.querySelector('#rules-range-module-'+key);if(input)module[key+'Size']=input.value.trim()===''?undefined:Math.max(0,Number(input.value)||0);});if(Number.isFinite(module.maxSize))module.maxSize=Math.max(module.minSize||0,module.maxSize);syncElements();refresh();commit(before,'Edit rules module');}
	function capModuleAtCurrentSize(){var range=selected(),module=selectedModule();if(!range||!module)return;var before=snapshot(),layout=moduleLayouts(range).find(function(layout){return layout.module.id===module.id;});module.maxSize=Math.round(layout.pixels);syncElements();refresh();commit(before,'Limit module to current height');}
	function moveSelectedModule(delta){var range=selected(),module=selectedModule();if(!range||!module)return;var index=range.modules.indexOf(module),next=Math.max(0,Math.min(range.modules.length-1,index+Number(delta)));if(next===index)return;var before=snapshot();range.modules.splice(index,1);range.modules.splice(next,0,module);syncElements();refresh();commit(before,'Reorder rules module');}
	function elementTarget(entry){return entry.kind==='text'?card.text?.[entry.key]:(card.frames||[]).find(function(frame){return frame.designLayerId===entry.key;});}
	function elementBounds(entry){var target=elementTarget(entry);return target&&(entry.kind==='text'?target:target.bounds);}
	function allAttachments(){return ranges().flatMap(function(range){return range.modules.flatMap(function(module){return module.elements;});});}
	function refreshElements(){
		var available=document.querySelector('#rules-range-element-list'),attached=document.querySelector('#rules-range-attached-list');
		if(!available||!attached)return;
		var previous=available.value,previousAttached=attached.value,used=new Set(allAttachments().map(function(entry){return entry.kind+':'+entry.key;}));
		available.innerHTML='';attached.innerHTML='';
		function option(list,value,label){var item=document.createElement('option');item.value=value;item.textContent=label;list.appendChild(item);}
		Object.entries(card.text||{}).forEach(function(pair){if(!used.has('text:'+pair[0]))option(available,'text:'+pair[0],'Text: '+(pair[1].name||pair[0]));});
		(card.frames||[]).forEach(function(frame){if(!frame.designLayerId&&typeof ensureDesignLayerId==='function')ensureDesignLayerId(frame);if(frame.designLayerId&&!used.has('frame:'+frame.designLayerId))option(available,'frame:'+frame.designLayerId,'Image: '+(frame.name||'Frame layer'));});
		if(Array.from(available.options).some(function(item){return item.value===previous;}))available.value=previous;
		var module=selectedModule();(module?.elements||[]).forEach(function(entry,index){var target=elementTarget(entry);option(attached,String(index),(entry.kind==='text'?'Text: ':'Image: ')+(target?.name||entry.key));});
		if(Array.from(attached.options).some(function(item){return item.value===previousAttached;}))attached.value=previousAttached;
		available.disabled=!module||!available.options.length;attached.disabled=!module||!attached.options.length;
		refreshAttachedInputs();
	}
	function selectedAttachment(){var module=selectedModule(),list=document.querySelector('#rules-range-attached-list');if(!module||!list||!list.options.length)return null;return module.elements[Number(list.value)]||null;}
	function offsetBounds(bounds,container,anchor){return{x:(bounds.x-container.x-(anchor?.x==='right'?container.width:0))*card.width,y:(bounds.y-container.y-(anchor?.y==='bottom'?container.height:0))*card.height,width:bounds.width*card.width,height:bounds.height*card.height};}
	function applyOffset(bounds,container,offset,anchor){bounds.x=container.x+(anchor?.x==='right'?container.width:0)+offset.x/card.width;bounds.y=container.y+(anchor?.y==='bottom'?container.height:0)+offset.y/card.height;bounds.width=offset.width/card.width;bounds.height=offset.height/card.height;}
	function refreshAttachedInputs(){
		var entry=selectedAttachment(),range=selected(),module=selectedModule();
		var layout=range&&module?moduleLayouts(range).find(function(item){return item.module.id===module.id;}):null;
		if(entry&&!entry.offset&&layout&&!entry.layoutOnly){
			var bounds=elementBounds(entry);
			if(entry.relative){entry.offset={x:entry.relative.x*layout.bounds.width*card.width,y:entry.relative.y*layout.bounds.height*card.height,width:entry.relative.width*layout.bounds.width*card.width,height:entry.relative.height*layout.bounds.height*card.height};delete entry.relative;}
			else if(bounds)entry.offset=offsetBounds(bounds,layout.bounds);
		}
		['x','y','width','height'].forEach(function(axis){var input=document.querySelector('#rules-range-attached-'+axis);if(!input)return;input.disabled=!entry||!!(entry.layoutOnly&&entry.relative);input.value=entry?.offset?Math.round(entry.offset[axis]*100)/100:'';});
	}
	function updateAttachedOffsets(){var entry=selectedAttachment();if(!entry||entry.layoutOnly&&entry.relative)return;var before=snapshot();entry.offset=entry.offset||{x:0,y:0,width:10,height:10};['x','y','width','height'].forEach(function(axis){var input=document.querySelector('#rules-range-attached-'+axis),value=Number(input?.value);if(Number.isFinite(value))entry.offset[axis]=axis==='width'||axis==='height'?Math.max(1,value):value;});syncElements();refreshAttachedInputs();commit(before,'Edit module anchor');}
	function attachedBounds(entry,container){var result={};applyOffset(result,container,entry.offset,entry.anchor);return result;}
	function relativeBounds(bounds,container){return{x:(bounds.x-container.x)/container.width,y:(bounds.y-container.y)/container.height,width:bounds.width/container.width,height:bounds.height/container.height};}
	function applyRelative(bounds,container,relative){bounds.x=container.x+relative.x*container.width;bounds.y=container.y+relative.y*container.height;bounds.width=relative.width*container.width;bounds.height=relative.height*container.height;}
	function attachSelectedElement(){
		var module=selected(),active=selectedModule(),value=document.querySelector('#rules-range-element-list')?.value;
		if(!module||!active||!value)return;
		var separator=value.indexOf(':'),entry={kind:value.slice(0,separator),key:value.slice(separator+1)},bounds=elementBounds(entry),layout=moduleLayouts(module).find(function(item){return item.module.id===active.id;});
		if(!bounds||!layout||!layout.bounds.width||!layout.bounds.height)return;
		var before=snapshot();entry.offset=offsetBounds(bounds,layout.bounds);active.elements.push(entry);refreshElements();commit(before,'Attach module element');
	}
	function detachSelectedElement(){var module=selectedModule(),index=Number(document.querySelector('#rules-range-attached-list')?.value);if(!module||!Number.isInteger(index)||index<0||index>=module.elements.length)return;var before=snapshot(),entry=module.elements.splice(index,1)[0];if(entry.kind==='text'&&!allAttachments().some(function(other){return other.kind==='text'&&other.key===entry.key;})){var field=elementTarget(entry);if(field){field.rangeFontReduction=0;field.rangeUniformTextSize=false;}}refreshElements();commit(before,'Detach module element');}
	// Stage rules sit below a banner (except in the opening section). Keep
	// saved offsets intact and give the planner and renderer identical insets.
	function stageBody(field,key){
		return card.version==='classRange' && !!field &&
			(/^level\d+c$/i.test(key)||/^\d+ - Text(?: Copy)*$/i.test(field.name||'')) &&
			/\bstage\b/i.test(card.text?.type?.text||'');
	}
	function stageInsets(range,module,entry){
		if(entry.kind!=='text'||!entry.offset||!Number.isFinite(entry.fitHeight)||
			entry.anchor?.y==='bottom'||!stageBody(elementTarget(entry),entry.key))return entry;
		const banner=module.elements.find(e=>e.kind==='frame'&&e.offset&&
			(e.role==='banner'||elementTarget(e)?.classRangeBanner));
		const first=range.modules[0].elements.find(e=>e.kind==='text'&&e.offset&&stageBody(elementTarget(e),e.key));
		const header=banner?Math.max(0,banner.offset.y+banner.offset.height):
			Math.max(0,entry.offset.y-(first?.offset.y??entry.fitHeight));
		// High Charity's lower clearance is about 19 px at 2010 x 2814.
		const gap=Math.max(Math.round(19*card.height/2814),entry.fitHeight);
		return {...entry,offset:{...entry.offset,y:header+gap},fitHeight:gap};
	}
	function syncElements(options){
		var changedText=false,changedFrames=false;
		ranges().forEach(function(range){var uniformLanes=new Map(),lanes=[];moduleLayouts(range).forEach(function(layout){layout.module.elements.forEach(function(entry){entry=stageInsets(range,layout.module,entry);var bounds=elementBounds(entry);if(!bounds)return;if(entry.offset){applyOffset(bounds,layout.bounds,entry.offset,entry.anchor);if(Number.isFinite(entry.fitHeight))bounds.height=Math.max(1,layout.bounds.height*card.height-entry.offset.y-entry.fitHeight)/card.height;}else if(entry.relative)applyRelative(bounds,layout.bounds,entry.relative);else return;if(entry.kind==='text')changedText=true;else changedFrames=true;});var groups=new Map();layout.module.elements.forEach(function(entry){if(entry.kind!=='text'||!entry.collisionGroup)return;if(!groups.has(entry.collisionGroup))groups.set(entry.collisionGroup,[]);groups.get(entry.collisionGroup).push(entry);});groups.forEach(function(entries){var cost=entries.find(function(item){return item.collisionRole==='cost';}),name=entries.find(function(item){return item.collisionRole==='name';});if(cost&&name)lanes.push({cost:cost,name:name});});});lanes.forEach(function(lane){var left=elementTarget(lane.cost),right=elementTarget(lane.name);if(!left||!right)return;var base=Math.min(left.x,right.x),end=Math.max(left.x+left.width,right.x+right.width),total=(end-base)*card.width,gap=card.version==='classRange'?Math.max(5,card.width*.016):Math.max(5,card.width*.004),desired=measureSingleLine(left,Number(left.rangeFontReduction)||0)+gap,share=Math.min(total*.65,Math.max(gap+1,desired));var leftEnd=Math.min(left.x+left.width,base+(share-gap)/card.width),rightStart=Math.max(right.x,base+share/card.width);left.rangeClip={x:left.x,y:left.y,width:Math.max(1,(leftEnd-left.x)*card.width)/card.width,height:left.height};right.rangeClip={x:rightStart,y:right.y,width:Math.max(1,(Math.min(right.x+right.width,end)-rightStart)*card.width)/card.width,height:right.height};[[left,left.rangeClip.width*card.width,'cost'],[right,right.rangeClip.width*card.width,'name']].forEach(function(part){var field=part[0],available=part[1],reduction=Number(field.rangeFontReduction)||0;field.clipToBounds=true;while(reduction<Math.ceil((Number(field.size)||.038)*card.height+(parseInt(field.fontSize||'0',10)||0))-1&&measureSingleLine(field,reduction)>available)reduction++;field.rangeFontReduction=reduction;if(range.uniformTextSize)uniformLanes.set(part[2],Math.max(uniformLanes.get(part[2])||0,reduction));});});if(range.uniformTextSize)lanes.forEach(function(lane){[['cost',lane.cost],['name',lane.name]].forEach(function(pair){var field=elementTarget(pair[1]);if(field)field.rangeFontReduction=uniformLanes.get(pair[0])||0;});});});
		if(options?.redraw!==false&&changedFrames&&typeof drawFrames==='function')drawFrames();
		if(options?.schedule!==false&&changedText&&typeof drawTextBuffer==='function')drawTextBuffer();
	}
	function reflowForText(key){if(ranges().some(function(range){return range.autoSizeModules&&range.modules.some(function(module){return module.elements.some(function(entry){return entry.kind==='text'&&entry.key===key;});});}))syncElements();}
	function updateElementRelative(kind,key,options){var range=ranges().find(function(item){return item.modules.some(function(module){return module.elements.some(function(entry){return entry.kind===kind&&entry.key===key;});});});if(!range)return;var layout=moduleLayouts(range).find(function(item){return item.module.elements.some(function(entry){return entry.kind===kind&&entry.key===key;});}),entry=layout.module.elements.find(function(item){return item.kind===kind&&item.key===key;}),bounds=elementBounds(entry);if(bounds&&layout.bounds.width&&layout.bounds.height){entry.offset=offsetBounds(bounds,layout.bounds,entry.anchor);if(options?.resizeVertical)delete entry.fitHeight;delete entry.relative;}}
	function updateAllRelative(){ranges().forEach(function(range){moduleLayouts(range).forEach(function(layout){layout.module.elements.forEach(function(entry){updateElementRelative(entry.kind,entry.key);});});});}
	function removeElementReferences(kind,key){ranges().forEach(function(range){range.modules.forEach(function(module){module.elements=module.elements.filter(function(entry){return entry.kind!==kind||entry.key!==key;});});});refreshElements();}
	function snapBounds(bounds,action,excludedRangeId,excludedElement){
		if(!bounds)return bounds;
		var guidesX=[],guidesY=[],centersX=[],centersY=[];
		function addGuides(box){if(!box||!Number.isFinite(box.x)||!Number.isFinite(box.y)||!(box.width>0)||!(box.height>0)||box===bounds)return;guidesX.push(box.x,box.x+box.width);guidesY.push(box.y,box.y+box.height);centersX.push(box.x+box.width/2);centersY.push(box.y+box.height/2);}
		ranges().forEach(function(range){
			if(range.id===excludedRangeId)return;
			var boxes=[range.bounds].concat(moduleLayouts(range).map(function(item){return item.bounds;}));
			boxes.forEach(addGuides);
		});
		Object.entries(card.text||{}).forEach(function(pair){if(excludedElement?.kind==='text'&&excludedElement.key===pair[0])return;addGuides(pair[1]);});
		(card.frames||[]).forEach(function(frame){if(excludedElement?.kind==='frame'&&excludedElement.key===frame.designLayerId)return;addGuides(frame.bounds);});
		var threshold=8,mode=action||'resize';
		function nearest(value,guides,dimension){var result=null,distance=threshold/dimension;guides.forEach(function(guide){var delta=guide-value;if(Math.abs(delta)<distance){distance=Math.abs(delta);result=delta;}});return result;}
		function axis(position,length,guides,centers,dimension,startEdge,endEdge){
			var start=bounds[position],end=start+bounds[length],snapStart=nearest(start,guides,dimension),snapEnd=nearest(end,guides,dimension);
			if(mode==='move'){var snapCenter=nearest(start+bounds[length]/2,centers,dimension),candidates=[snapStart,snapEnd,snapCenter].filter(function(value){return value!==null;});if(candidates.length)bounds[position]+=candidates.reduce(function(best,value){return Math.abs(value)<Math.abs(best)?value:best;});return;}
			var updateStart=mode==='resize'||mode.includes(startEdge),updateEnd=mode==='resize'||mode.includes(endEdge);
			if(updateStart&&snapStart!==null){bounds[position]+=snapStart;bounds[length]-=snapStart;}
			if(updateEnd&&snapEnd!==null)bounds[length]+=snapEnd;
			bounds[length]=Math.max(10/dimension,bounds[length]);
		}
		axis('x','width',guidesX,centersX,card.width,'left','right');axis('y','height',guidesY,centersY,card.height,'top','bottom');
		return bounds;
	}
	function measureModuleText(field,width,reduction){
		var content=normalizeCardTextWhitespace(field.text).replace(/\{(?:lns|line|br|bar)\}/gi,'\n').replace(/\{[^{}]*\}/g,'').replace(/~/g,card.text?.title?.text||'');
		if(!content.trim())return 0;
		var size=Math.max(1,(Number(field.size)||.038)*card.height+(parseInt(field.fontSize||'0',10)||0)-reduction);
		var context=measureModuleText.context||(measureModuleText.context=document.createElement('canvas').getContext('2d'));
		context.font=(field.fontStyle||'')+' '+size+'px '+(field.font||'mplantin');
		var lines=0;content.split(/\n/).forEach(function(paragraph){var line='',words=paragraph.split(/\s+/);words.forEach(function(word){if(!word)return;var next=line?line+' '+word:word;if(context.measureText(next).width>width&&line){lines++;line=word;}else line=next;});lines++;});
		return Math.ceil(lines*size*(1.15+(Number(field.lineSpacing)||0)) + size*.2);
	}
	function measureSingleLine(field,reduction){var content=normalizeCardTextWhitespace(field.text).replace(/\{[^{}]*\}/g,'◆');var size=Math.max(1,(Number(field.size)||.038)*card.height+(parseInt(field.fontSize||'0',10)||0)-reduction),context=measureModuleText.context||(measureModuleText.context=document.createElement('canvas').getContext('2d'));context.font=(field.fontStyle||'')+' '+size+'px '+(field.font||'mplantin');return context.measureText(content).width;}
	function moduleMinimum(module,axis,reduction,uniformAdjustments){
		var minimum=10;
		module.elements.forEach(function(entry){var field=elementTarget(entry),offset=entry.offset;if(entry.layoutOnly||!field||!offset)return;
			var start=axis==='y'?offset.y:offset.x,extent=axis==='y'?offset.height:offset.width;
			if(entry.kind==='text'&&axis==='y')extent=Math.max(measureModuleText(field,offset.width,reduction+(uniformAdjustments.get(field)||0)),field.oneLine?offset.height:0);
			minimum=Math.max(minimum,start+extent+(entry.kind==='text'&&axis==='y'?Math.max(3,((Number(field.size)||.038)*card.height-reduction)*.15):0));
		});
		return minimum;
	}
	// Keep the measured plan outside saved projects. Geometry changes and text
	// edits invalidate it; subsequent guideline/layout queries reuse it.
	var renderedModulePlans=new WeakMap();
	function renderedPlanSignature(range){
		return JSON.stringify({width:card.width,height:card.height,version:card.version,title:card.text?.title?.text,stageType:card.version==='classRange'?card.text?.type?.text:undefined,
			bounds:range.bounds,direction:range.direction,auto:range.autoSizeModules,uniform:range.uniformTextSize,limit:range.maxFontReduction,
			modules:range.modules.map(module=>({size:module.size,sizing:module.sizing,min:module.minSize,max:module.maxSize,preferred:module.preferredSize,elements:module.elements.map(entry=>{
				var field=elementTarget(entry);
				return {entry:entry,field:entry.kind==='text'&&field?Object.fromEntries(Object.entries(field).filter(([key])=>!['x','y','width','height','rangeFontReduction','rangeUniformTextSize','rangeClip','clipToBounds'].includes(key))):null};
			})}))});
	}
	function uniformModuleAdjustments(range){
		var adjustments=new Map(),smallest=new Map();
		if(!range.uniformTextSize)return adjustments;
		for(var module of range.modules)for(var entry of module.elements){
			if(entry.layoutOnly||entry.kind!=='text')continue;var field=elementTarget(entry);if(!field)continue;
			var style=(Number(field.size)||.038)+':'+(field.font||'mplantin'),modifier=parseInt(field.fontSize||'0',10)||0;
			smallest.set(style,Math.min(smallest.has(style)?smallest.get(style):modifier,modifier));
		}
		for(var module of range.modules)for(var entry of module.elements){
			if(entry.layoutOnly||entry.kind!=='text')continue;var field=elementTarget(entry);if(!field)continue;
			var style=(Number(field.size)||.038)+':'+(field.font||'mplantin');
			adjustments.set(field,(parseInt(field.fontSize||'0',10)||0)-smallest.get(style));
		}
		// Take Point must use one actual pixel size even when its two defaults differ.
		var pair=takePointFields();
		if(takePointRange(range,pair)){
			var common=Math.min(...pair.map(item=>baseFontPixels(item.field)));
			for(var item of pair)adjustments.set(item.field,baseFontPixels(item.field)-common);
		}
		return adjustments;
	}
	function solveRenderedPlan(range,measure,forcedReduction){
		var total=Math.max(1,Math.round(range.bounds.height*card.height)),adjustments=uniformModuleAdjustments(range);
		var maxReduction=Number.isFinite(range.maxFontReduction)?Math.max(0,Math.floor(range.maxFontReduction)):Infinity;
		var moduleCaps=range.modules.map(module=>{
			var cap=maxReduction,hasFont=false;
			for(var entry of module.elements){
				var field=elementTarget(entry);
				if(entry.layoutOnly||entry.kind!=='text'||!field||field.hidden||!String(field.text||'').trim())continue;
				hasFont=true;
				var base=Math.round((Number(field.size)||.038)*card.height)+(parseInt(field.fontSize||'0',10)||0)-(adjustments.get(field)||0);
				cap=Math.min(cap,Math.max(0,base-1));
			}
			return hasFont?Math.max(0,cap):Infinity;
		});
		var measurements=range.modules.map(()=>new Map());
		function need(index,reduction){
			var cached=measurements[index];if(cached.has(reduction))return cached.get(reduction);
			var module=range.modules[index],minimum=Math.max(10,module.minSize||0,module.sizing==='fixed'?module.size:0),blocked=false;
			for(var entry of module.elements){
				var field=elementTarget(entry);if(entry.layoutOnly||!field||field.hidden)continue;
				var fittedEntry=stageInsets(range,module,entry),offset=fittedEntry.offset,relative=entry.relative;
				if(!offset&&!relative)continue;
				var isText=entry.kind==='text',hasText=isText&&String(field.text||'').trim(),required=0;
				if(hasText&&!field.oneLine&&!entry.collisionGroup){
					var width=offset?offset.width:relative.width*range.bounds.width*card.width;
					required=measure(field,Math.max(1,width),reduction+(adjustments.get(field)||0),total);
					if(!Number.isFinite(required))required=measureModuleText(field,width,reduction+(adjustments.get(field)||0));
				}
				if(offset){
					var y=Number(offset.y)||0,h=Number(offset.height)||0;
					if(isText&&Number.isFinite(entry.fitHeight)&&entry.anchor?.y!=='bottom'){
						// The real textbox is module height minus its top and bottom
						// padding. Reserve a rounding pixel so final render agrees.
						minimum=Math.max(minimum,y+Math.max(1,field.oneLine?h:required)+(Number(fittedEntry.fitHeight)||0)+1);
					}else{
						if(hasText&&required>h+.01)blocked=true;
						if(entry.anchor?.y==='bottom')minimum=Math.max(minimum,-y);
						else minimum=Math.max(minimum,y+h);
					}
				}else if(relative){
					var fraction=Number(relative.height)||0;
					if(hasText&&required>0&&fraction>0)minimum=Math.max(minimum,(required+1)/fraction);
					else if(hasText&&required>0)blocked=true;
				}
			}
			var max=Number.isFinite(module.maxSize)?module.maxSize:Infinity;
			var result={height:Math.ceil(minimum),blocked:blocked||minimum>max+.01};cached.set(reduction,result);return result;
		}
		function evaluate(reductions){
			var needs=reductions.map((reduction,index)=>need(index,reduction));
			return {minimums:needs.map(item=>item.height),fits:!needs.some(item=>item.blocked)&&needs.reduce((sum,item)=>sum+item.height,0)<=total};
		}
		var finiteCaps=moduleCaps.filter(Number.isFinite);
		var commonCap=finiteCaps.length?(range.uniformTextSize?Math.min(...finiteCaps):Math.max(...finiteCaps)):0;
		if(!Number.isFinite(commonCap))commonCap=0;
		var reductionsFor=value=>moduleCaps.map(cap=>Math.min(cap,value));
		if(Number.isFinite(forcedReduction)){
			var forced=reductionsFor(Math.max(0,Math.min(commonCap,forcedReduction))),evaluated=evaluate(forced);
			return {reductions:forced,minimums:evaluated.minimums,fits:evaluated.fits};
		}
		var low=1,high=commonCap,best=commonCap,found=false;
		if(evaluate(reductionsFor(0)).fits)return {reductions:reductionsFor(0),minimums:evaluate(reductionsFor(0)).minimums,fits:true};
		while(low<=high){
			var candidate=Math.floor((low+high)/2);
			if(evaluate(reductionsFor(candidate)).fits){found=true;best=candidate;high=candidate-1;}else low=candidate+1;
		}
		var reductions=reductionsFor(best);
		// Independent text sizes can reclaim extra font size one module at a
		// time while maintaining the full range height budget.
		if(found&&!range.uniformTextSize){
			for(var index=0;index<reductions.length;index++){
				var low=0,high=reductions[index],best=high;
				while(low<=high){
					var candidate=Math.floor((low+high)/2),trial=reductions.slice();trial[index]=candidate;
					if(evaluate(trial).fits){best=candidate;high=candidate-1;}else low=candidate+1;
				}
				reductions[index]=best;
			}
		}
		var result=evaluate(reductions);
		return {reductions:reductions,minimums:result.minimums,fits:result.fits};
	}
	function fitRenderedModules(measure){
		var changed=ensureTakePointResponsiveRange();
		for(var range of ranges()){
			if(!range.autoSizeModules||range.direction==='horizontal'||range.kind==='rules-section'||!range.modules.length)continue;
			if(!range.modules.some(module=>module.elements.some(entry=>entry.kind==='text'&&elementTarget(entry))))continue;
			var signature=renderedPlanSignature(range),cached=renderedModulePlans.get(range);
			if(cached?.signature===signature)continue;
			var plan=solveRenderedPlan(range,measure);
			renderedModulePlans.set(range,{signature:signature,plan:plan});changed=true;
		}
		if(changed)syncElements({redraw:false,schedule:false});
		return changed;
	}

	// The height-only solver does not see the P/T collision region. Validate
	// the common size with the real renderer and, if necessary, jointly reduce
	// and reflow the two modules rather than independently shrinking one box.
	async function fitTakePointUniformText(measure,fits){
		var pair=takePointFields();if(pair.length!==2)return false;
		var range=ranges().find(item=>takePointRange(item,pair));
		// The attached Prototype section already has its own shared fit solver.
		if(range?.kind==='rules-section')return false;
		var common=Math.min(...pair.map(item=>baseFontPixels(item.field)));
		var maxReduction=common-1;
		if(Number.isFinite(range?.maxFontReduction))maxReduction=Math.min(maxReduction,Math.max(0,Math.floor(range.maxFontReduction)));
		var responsive=range&&range.autoSizeModules&&range.direction!=='horizontal';
		var cached=responsive?renderedModulePlans.get(range):null;
		var start=responsive&&cached?Math.max(0,...cached.plan.reductions.filter(Number.isFinite)):0;
		start=Math.min(start,maxReduction);
		function setSize(reduction){
			var plan=null;
			if(responsive){
				plan=solveRenderedPlan(range,measure,reduction);
				renderedModulePlans.set(range,{signature:renderedPlanSignature(range),plan:plan});
				syncElements({redraw:false,schedule:false});
			}
			// Set actual size, not merely an equal reduction from potentially
			// different starting sizes. P/T, mana, and headers are not linked.
			for(var item of pair){
				item.field.rangeFontReduction=baseFontPixels(item.field)-common+reduction;
				item.field.rangeUniformTextSize=true;
			}
			return !plan||plan.fits;
		}
		async function check(){
			var good=true;
			for(var item of pair)if(String(item.field.text||'').trim()&&!await fits(item.field,item.key))good=false;
			return good;
		}
		async function attempt(reduction){var planFits=setSize(reduction),textFits=await check();return planFits&&textFits;}
		// Reuse the current responsive plan when it already fits the real layout.
		if(responsive&&cached&&cached.plan.fits&&pair.every(item=>item.field.rangeUniformTextSize&&baseFontPixels(item.field)-Number(item.field.rangeFontReduction||0)===common-start)){
			if(await check())return false;
		}else if(await attempt(start))return !!responsive;
		var low=start+1,high=maxReduction,best=maxReduction,found=false;
		while(low<=high){
			var candidate=Math.floor((low+high)/2);
			if(await attempt(candidate)){found=true;best=candidate;high=candidate-1;}else low=candidate+1;
		}
		setSize(found?best:maxReduction);
		return !!responsive;
	}

	// Reserve the measured height in every module first. Distribute only
	// genuine surplus to flexible modules, respecting their caps.
	function allocateRenderedHeights(modules,minimums,total,mainIndex){
		var ceil=modules.map(module=>Number.isFinite(module.maxSize)?module.maxSize:Infinity),floor=modules.map((module,i)=>Math.min(ceil[i],Math.max(0,module.minSize||0,module.sizing==='fixed'?module.size:0)));
		var sizes=minimums.map((needed,i)=>Math.max(floor[i],Math.min(ceil[i],needed)));
		var delta=total-sizes.reduce((sum,height)=>sum+height,0);
		if(delta<-.01){
			// A truly impossible layout must not silently extend beyond the range.
			// Reclaim space above the declared minimums proportionally.
			var capacity=sizes.reduce((sum,height,i)=>sum+Math.max(0,height-floor[i]),0);
			if(capacity>0){
				var shrink=Math.min(-delta,capacity);
				sizes=sizes.map((height,i)=>height-shrink*Math.max(0,height-floor[i])/capacity);
			}
		}else if(delta>.01){
			// Take Point grows to its measured text height, then gives unused
			// space to the main rules instead of enlarging the reminder box.
			if(Number.isInteger(mainIndex)&&mainIndex>=0&&mainIndex<modules.length){var extra=Math.min(delta,Math.max(0,ceil[mainIndex]-sizes[mainIndex]));sizes[mainIndex]+=extra;delta-=extra;}
			// A preferred height is restored whenever the other modules fit.
			// It is not a minimum, so long rules can reclaim that space first.
			for(var i=0;i<modules.length&&delta>.01;i++){
				if(!Number.isFinite(modules[i].preferredSize))continue;
				var extra=Math.max(0,Math.min(delta,ceil[i]-sizes[i],modules[i].preferredSize-sizes[i]));
				sizes[i]+=extra;delta-=extra;
			}
			var available=modules.map((module,i)=>i).filter(i=>modules[i].sizing==='flex'&&sizes[i]<ceil[i]);
			while(delta>.01&&available.length){
				var weight=available.reduce((sum,i)=>sum+modules[i].size,0),allocated=0;
				for(var i of available){
					var share=Math.min(ceil[i]-sizes[i],delta*modules[i].size/weight);
					sizes[i]+=share;allocated+=share;
				}
				if(allocated<.01)break;
				delta-=allocated;available=available.filter(i=>sizes[i]<ceil[i]-.01);
			}
		}
		return sizes;
	}
	function moduleLayouts(range){
		range=normalizeRange(range||{},0);
		if(range.kind==='rules-section'){var attached=window.FrameSectionTools?.sectionLayouts(range);if(attached)return attached;}
		var vertical=range.direction!=='horizontal',axis=vertical?'y':'x',axisPixels=(vertical?range.bounds.height*card.height:range.bounds.width*card.width),fixed=range.modules.reduce(function(sum,module){return sum+(module.sizing==='fixed'?module.size:0);},0),flexWeight=range.modules.reduce(function(sum,module){return sum+(module.sizing==='flex'?module.size:0);},0),overflow=fixed>axisPixels,fixedScale=overflow&&fixed?axisPixels/fixed:1,remaining=Math.max(0,axisPixels-fixed),cursor=0,reductions=range.modules.map(function(){return 0;}),minimums=[],uniformAdjustments=new Map(),smallestByStyle=new Map();
		uniformAdjustments=uniformModuleAdjustments(range);
		var measured=range.autoSizeModules&&vertical?renderedModulePlans.get(range):null;
		var exactPlan=measured&&measured.signature===renderedPlanSignature(range)?measured.plan:null;
		if(exactPlan){reductions=exactPlan.reductions.slice();minimums=exactPlan.minimums.slice();}
		else if(range.autoSizeModules&&vertical){
			var maxReduction=Number.isFinite(range.maxFontReduction)?range.maxFontReduction:Math.max(1,...range.modules.flatMap(function(module){return module.elements.filter(function(entry){return entry.kind==='text';}).map(function(entry){var field=elementTarget(entry)||{};return Math.ceil((Number(field.size)||.038)*card.height+(parseInt(field.fontSize||0,10)||0));});}));
			function needs(){return range.modules.map(function(module,i){return Math.max(module.sizing==='fixed'?module.size:0,moduleMinimum(module,axis,reductions[i],uniformAdjustments));});}
			minimums=needs();
			function tooLarge(){return minimums.reduce(function(a,b){return a+b;},0)>axisPixels||minimums.some(function(value,i){return Number.isFinite(range.modules[i].maxSize)&&value>range.modules[i].maxSize;});}
			if(range.uniformTextSize){while(tooLarge()&&reductions[0]<maxReduction){reductions=reductions.map(function(n){return n+1;});minimums=needs();}}
			else {for(var pass=0;pass<maxReduction*range.modules.length&&tooLarge();pass++){var largest=minimums.reduce(function(best,value,i){return reductions[i]<maxReduction&&value>minimums[best]||reductions[best]>=maxReduction&&reductions[i]<maxReduction?i:best;},0);if(reductions[largest]>=maxReduction)break;reductions[largest]++;minimums=needs();}}
		}
		range.modules.forEach(function(module,i){module.elements.forEach(function(entry){if(entry.kind==='text'){var field=elementTarget(entry);if(field&&range.kind!=='rules-section'){field.rangeFontReduction=entry.layoutOnly?0:reductions[i]+(uniformAdjustments.get(field)||0);field.rangeUniformTextSize=!entry.layoutOnly&&range.uniformTextSize;}}});});
		var minimumTotal=minimums.reduce(function(a,b){return a+b;},0),surplus=Math.max(0,axisPixels-minimumTotal),lastFlex=range.modules.map(function(module,i){return module.sizing==='flex'?i:-1;}).filter(function(i){return i>=0;}).pop();
		var allocations=range.modules.map(function(module,i){var pixels;
			if(range.autoSizeModules&&vertical){pixels=minimums[i]||10;if(i===lastFlex||lastFlex===undefined&&i===range.modules.length-1)pixels+=surplus;}
			else pixels=module.sizing==='fixed'?module.size*fixedScale:(flexWeight?remaining*module.size/flexWeight:0);
			return Math.max(module.minSize||0,Math.min(Number.isFinite(module.maxSize)?module.maxSize:Infinity,pixels));});
		if(exactPlan||(range.autoSizeModules&&vertical&&range.modules.some(module=>Number.isFinite(module.preferredSize))))allocations=allocateRenderedHeights(range.modules,minimums,axisPixels,range.takePointResponsiveLayout?range.modules.findIndex(module=>module.elements.some(entry=>entry.kind==='text'&&entry.key===takePointFields()[1]?.key)):undefined);
		else if(range.modules.some(function(module){return module.minSize>0||Number.isFinite(module.maxSize);})){var delta=axisPixels-allocations.reduce(function(a,b){return a+b;},0);var eligible=range.modules.map(function(module,i){return i;}).sort(function(a,b){return (range.modules[b].sizing==='flex')-(range.modules[a].sizing==='flex');});eligible.forEach(function(i){var module=range.modules[i],change=delta>0?Math.min(delta,(Number.isFinite(module.maxSize)?module.maxSize:Infinity)-allocations[i]):Math.max(delta,(module.minSize||0)-allocations[i]);allocations[i]+=change;delta-=change;});}
		var tooSmall=minimums.some(function(value,i){return value>allocations[i]+.01;});range.fitOverflow=!!(exactPlan&&!exactPlan.fits)||tooSmall||allocations.reduce(function(a,b){return a+b;},0)>axisPixels+.01;
		return range.modules.map(function(module,i){var pixels=allocations[i],fraction=axisPixels>0?pixels/axisPixels:0,bounds={x:range.bounds.x,y:range.bounds.y,width:range.bounds.width,height:range.bounds.height};if(vertical){bounds.y+=range.bounds.height*cursor;bounds.height=range.bounds.height*fraction;}else{bounds.x+=range.bounds.width*cursor;bounds.width=range.bounds.width*fraction;}cursor+=fraction;return{module:module,bounds:bounds,pixels:pixels,overflow:overflow||range.fitOverflow};});
	}
	window.RulesRange={stageBody,fitRenderedModules:fitRenderedModules,fitTakePointUniformText:fitTakePointUniformText,isTakePointBodyField:field=>takePointFields().some(item=>item.field===field),attachedBounds:attachedBounds,measureModuleText:measureModuleText,add:add,remove:remove,removeSelected:removeSelected,select:select,renameSelected:renameSelected,updateOptions:updateOptions,updateBounds:updateBounds,refresh:refresh,refreshInputs:refreshInputs,refreshElements:refreshElements,refreshAttachedInputs:refreshAttachedInputs,updateAttachedOffsets:updateAttachedOffsets,snapBounds:snapBounds,getSelected:selected,getSelectedModule:selectedModule,getAll:ranges,getModuleLayouts:moduleLayouts,addModule:addModule,duplicateSelectedModule:duplicateSelectedModule,removeSelectedModule:removeSelectedModule,removeModuleElement:removeModuleElement,selectModule:selectModule,updateModule:updateModule,capModuleAtCurrentSize:capModuleAtCurrentSize,moveSelectedModule:moveSelectedModule,attachSelectedElement:attachSelectedElement,detachSelectedElement:detachSelectedElement,syncElements:syncElements,reflowForText:reflowForText,updateElementRelative:updateElementRelative,updateAllRelative:updateAllRelative,removeElementReferences:removeElementReferences,clone:clone,removeOwnedElements:removeOwnedElements};
	window.addEventListener('frameworkspacechanged',refresh);if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',refresh);else refresh();
})();
