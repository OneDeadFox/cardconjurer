(function () {
	'use strict';

	var templateCard = null;
	var artDirectoryHandle = null;
	var activeArtObjectUrl = '';
	var activeImageFieldObjectUrls = {};
	var namedTemplateCache = {};
	var builtInLayoutCache = {};
	var activeTransformLayout = false;

	function cloneSerializableCard(sourceCard) {
		var cloned = JSON.parse(JSON.stringify(sourceCard));
		(cloned.frames || []).forEach(function (frame) {
			delete frame.image;
			(frame.masks || []).forEach(function (mask) {
				delete mask.image;
			});
		});
		return cloned;
	}

	function hasOwn(object, key) {
		return Object.prototype.hasOwnProperty.call(object, key);
	}

	function isMapped(fields, keys) {
		return keys.some(function (key) { return hasOwn(fields, key); });
	}

	function parseBoolean(value) {
		var normalized = String(value || '').trim().toLowerCase();
		if (!normalized) {
			return false;
		}
		return ['true', 'yes', 'y', '1', 'x'].includes(normalized);
	}


	var frameAliases = {
		initiative: 'TokenInitiative',
		initiativetoken: 'TokenInitiative',
		tokeninitiative: 'TokenInitiative',
		token: 'TokenRegular-1',
		tokenregular: 'TokenRegular-1',
		regulartoken: 'TokenRegular-1',
		m15: 'M15Regular-1',
		regular: 'M15Regular-1',
		regularlands: 'M15Regular-1',
		modalregular: 'M15Regular-1',
		transform: 'M15Regular-1',
		transformregular: 'M15Regular-1',
		transformregularfront: 'M15Regular-1',
		transformregularback: 'M15Regular-1',
		m15regular: 'M15Regular-1',
		m15regular1: 'M15Regular-1',
		m15accurate: 'M15RegularNew',
		m15regularaccurate: 'M15RegularNew',
		m15regularnew: 'M15RegularNew',
		universesbeyond: 'UB',
		ub: 'UB',
		ubregular: 'UB',
		borderless: 'Borderless',
		m15borderless: 'Borderless',
		borderlessub: 'BorderlessUB',
		universesbeyondborderless: 'BorderlessUB',
		etched: 'Etched',
		phyrexian: 'Praetors',
		praetors: 'Praetors',
		seventh: 'Seventh',
		seventhedition: 'Seventh',
		'7th': 'Seventh',
		eighth: '8th',
		eighthedition: '8th',
		'8th': '8th',
		extendedart: 'M15BoxTopper',
		m15extendedart: 'M15BoxTopper',
		m15boxtopper: 'M15BoxTopper',
		boxtopper: 'M15BoxTopper',
		m15extendedartshort: 'M15ExtendedArtShort',
		extendedartshort: 'M15ExtendedArtShort',
		fullart: 'FullArtNew',
		fullartaccurate: 'FullArtNew',
		japanshowcase: 'JapanShowcase',
		vault: 'Vault',
		adventure: 'Adventure',
		omen: 'Omen',
		prepare: 'Prepare',
		circuit: 'Circuit',
		m15eighth: 'M15Eighth',
		m15eighthub: 'M15EighthUB'
	};

	function normalizeFrameValue(value) {
		return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
	}

	function resolveFrameType(frameType, frameVariant) {
		var typeKey = normalizeFrameValue(frameType);
		var variantKey = normalizeFrameValue(frameVariant);
		var combinedKey = typeKey + variantKey;
		return frameAliases[combinedKey] || frameAliases[typeKey] || frameAliases[variantKey] || '';
	}

	function requestedFramePack(fields, key) {
		return normalizeFrameValue(fields.frameType) === key ||
			normalizeFrameValue(fields.frameType) + normalizeFrameValue(fields.frameVariant) === key;
	}

	function parseFrameColors(colorValue, identityValue, manaCost) {
		var colorText = String(identityValue || colorValue || '').trim();
		var normalizedColor = normalizeFrameValue(colorText);
		if (['multi', 'multicolor', 'multicolored', 'multicolour', 'multicoloured'].includes(normalizedColor)) {
			colorText = String(identityValue || manaCost || '');
		} else if (!colorText) {
			colorText = String(manaCost || '');
		}

		if (['colorless', 'colourless', 'artifact', 'land', 'vehicle'].includes(normalizeFrameValue(colorText))) {
			return [];
		}

		var colorNames = {
			w: 'W',
			white: 'W',
			u: 'U',
			blue: 'U',
			b: 'B',
			black: 'B',
			r: 'R',
			red: 'R',
			g: 'G',
			green: 'G'
		};
		var colors = [];
		var tokens = String(colorText).toLowerCase().split(/[^a-z]+/).filter(Boolean);
		tokens.forEach(function (token) {
			if (colorNames[token] && !colors.includes(colorNames[token])) {
				colors.push(colorNames[token]);
			} else if (/^[wubrg]+$/.test(token)) {
				token.toUpperCase().split('').forEach(function (letter) {
					if (!colors.includes(letter)) {
						colors.push(letter);
					}
				});
			}
		});
		return colors;
	}

	async function waitForCardFonts() {
		if (!document.fonts || typeof document.fonts.load !== 'function') {
			return;
		}
		var fonts = ['belerenb', 'belerenbsc', 'mplantin', 'gothammedium'];
		Object.keys(card.text || {}).forEach(function (key) {
			var font = card.text[key] && card.text[key].font;
			if (font && !fonts.includes(font)) {
				fonts.push(font);
			}
		});
		await Promise.all(fonts.map(function (font) {
			return document.fonts.load('16px "' + font + '"');
		}));
		await document.fonts.ready;
	}

	async function waitForFrameImages(callback) {
		if (typeof ImageLoadTracker !== 'undefined') {
			ImageLoadTracker.start();
		}
		try {
			await callback();
			if (typeof ImageLoadTracker !== 'undefined') {
				await ImageLoadTracker.waitForAll();
			}
		} finally {
			if (typeof ImageLoadTracker !== 'undefined') {
				ImageLoadTracker.stop();
			}
		}
		if (typeof drawFrames === 'function') {
			await drawFrames();
		}
	}

	async function restoreCapturedFrames(serializedFrames) {
		if (typeof addFrame !== 'function') {
			return;
		}
		await waitForFrameImages(async function () {
			card.frames = (serializedFrames || []).map(function (frame) {
				return JSON.parse(JSON.stringify(frame));
			});
			var frameList = document.querySelector('#frame-list');
			if (frameList) {
				frameList.innerHTML = '';
			}
			for (var frame of card.frames.slice().reverse()) {
				await addFrame([], frame);
			}
		});
	}

	// Transform selects the CSV face. A token still uses its own artwork and text layout.
	function tokenPack(pack) {
		return pack === 'TokenInitiative' || pack === 'TokenRegular-1';
	}

	function tokenFace(result) {
		return tokenPack(result.appliedBuiltInLayout) || /^token/i.test(result.card?.version || '');
	}

	function tokenLayers(pack, fields, layout) {
		if (pack === 'TokenInitiative') {
			return [{name:'Initiative Frame', src:'/img/frames/token/initiative/initiative.png'}];
		}
		// Keep identity order intact even if Color Bucket says Multicolor.
		var colors = parseFrameColors(fields.color, fields.colorIdentity, fields.manaCost);
		if (colors.length === 2) {
			// The first layer in the array paints last. Mask both halves so
			// transparent rules panels aren't double-composited on the right.
			var split = colors.map(function (letter, index) {
				var side = index ? 'Right' : 'Left';
				return {name:'Token Frame (' + side + ')',
					src:'/img/frames/token/regular/tokenFrame' + letter + 'Regular.png',
					masks:[{name:side+' Half',src:'/img/frames/mask'+side+'Half.png'}]};
			});
			if (layout.text.pt?.text?.trim()) split.unshift({name:'Token Power/Toughness',
				src:'/img/frames/m15/regular/m15PT' + colors[1] + '.png',
				bounds:{x:0.7573,y:0.8848,width:0.188,height:0.0733}});
			return split;
		}
		var letter = colors.length > 1 ? 'M' : colors[0] || (/artifact/i.test(layout.text.type?.text || '') ? 'A' : 'C');
		var layers = [{name:'Token Frame',src:'/img/frames/token/regular/' +
			(letter === 'C' ? 'frameC.png' : 'tokenFrame' + letter + 'Regular.png')}];
		if (layout.text.pt?.text?.trim()) layers.unshift({name:'Token Power/Toughness',
			src:'/img/frames/m15/regular/m15PT' + letter + '.png',
			bounds:{x:0.7573,y:0.8848,width:0.188,height:0.0733}});
		return layers;
	}

	async function applyMappedFrame(result) {
		if (tokenPack(result.appliedBuiltInLayout)) return result.appliedBuiltInLayout;
		if (result.appliedTemplateName) {
			if (!result.loadedNamedTemplate) {
				await restoreCapturedFrames(result.card.frames);
			}
			return 'Saved template: ' + result.appliedTemplateName;
		}
		if (result.transformFace && tokenFace(result)) {
			await restoreCapturedFrames(result.card.frames);
			return 'Captured token';
		}
		if (result.transformFace === 'front' || result.transformFace === 'back') {
			return applyTransformFrame(result);
		}
		var fields = result.fields;
		var hasFrameRequest = String(fields.frameType || '').trim() || String(fields.frameVariant || '').trim();
		if (!hasFrameRequest) {
			await restoreCapturedFrames(result.card.frames);
			return 'Captured template';
		}

		if (requestedFramePack(fields, 'regularlands')) return applyRegularLandFrame(result);
		var resolvedFrameType = resolveFrameType(fields.frameType, fields.frameVariant);
		if (!resolvedFrameType) {
			result.warnings.push('Frame Type "' + (fields.frameType || '') + '" with variant "' +
				(fields.frameVariant || '') + '" is not recognized; the captured frame was retained.');
			await restoreCapturedFrames(result.card.frames);
			return 'Captured template';
		}
		if (typeof autoFrameUnified !== 'function' ||
			(typeof getFrameTypeConfig === 'function' && !getFrameTypeConfig(resolvedFrameType))) {
			result.warnings.push('Automatic frame type "' + resolvedFrameType + '" is unavailable; the captured frame was retained.');
			await restoreCapturedFrames(result.card.frames);
			return 'Captured template';
		}

		var colors = parseFrameColors(fields.color, fields.colorIdentity,
			(card.text.mana && card.text.mana.text) || '');
		if (result.appliedBuiltInLayout) {
			card.frames = [];
			var frameList = document.querySelector('#frame-list');
			if (frameList) {
				frameList.innerHTML = '';
			}
		}
		await waitForFrameImages(async function () {
			await autoFrameUnified(
				resolvedFrameType,
				colors,
				(card.text.mana && card.text.mana.text) || '',
				(card.text.type && card.text.type.text) || '',
				(card.text.pt && card.text.pt.text) || ''
			);
		});
		result.card.csvImport.resolvedFrameType = resolvedFrameType;
		result.card.csvImport.frameColors = colors;
		return resolvedFrameType;
	}

	function basicLandSymbol(typeLine, name) {
		var line = String(typeLine || '');
		if (!/\bbasic\b/i.test(line) || !/\bland\b/i.test(line)) return '';
		var symbols = {plains:'W', island:'U', swamp:'B', mountain:'R', forest:'G'};
		var types = line.split(/[—–]/).slice(1).join(' ') || line;
		var matches = Object.keys(symbols).filter(type => new RegExp('\\b'+type+'\\b','i').test(types));
		if (matches.length === 1) return symbols[matches[0]];
		if (!matches.length && String(name || '').trim().toLowerCase() === 'wastes') return 'C';
		return '';
	}

	function landFrameColors(fields, typeLine, rules) {
		var basic = basicLandSymbol(typeLine, fields.name);
		if (basic) return basic === 'C' ? [] : [basic];
		var explicit = parseFrameColors(fields.color, fields.colorIdentity, '');
		if (explicit.length) return explicit;
		var found = [];
		String(rules || '').split(/\{(?:old)?flavor\}/i)[0].split(/[.\n]/).forEach(function(line) {
			var add = line.match(/\badd\b(.*)/i);
			if (!add) return;
			if (/any (?:one )?colou?r/i.test(add[1])) found.push('W','U','B','R','G');
			for (var match of add[1].matchAll(/\{([wubrg])\}/gi)) found.push(match[1].toUpperCase());
		});
		return [...new Set(found)];
	}

	async function applyRegularLandFrame(result) {
		var typeLine = String(card.text.type?.text || '');
		if (!/\bland\b/i.test(typeLine)) throw Error('Regular Lands requires a Land type line.');
		var colors = landFrameColors(result.fields, typeLine, card.text.rules?.text);
		var base = colors.length === 1 ? colors[0].toLowerCase() : colors.length ? 'm' : 'l';
		function landLayer(letter, role, right) {
			var masks = role ? [{name:role,src:'/img/frames/m15/regular/m15Mask'+role+'.png'}] : [];
			if (right) masks.push({name:'Right Half',src:'/img/frames/maskRightHalf.png'});
			return {name:letter.toUpperCase()+' Land '+(role || 'Frame'),src:'/img/frames/m15/regular/l'+letter+'.png',masks:masks};
		}
		var frames = [landLayer(base)];
		if (colors.length === 2) {
			['Pinline','Rules'].forEach(function(role) {
				frames.unshift(landLayer(colors[0].toLowerCase(), role, false));
				frames.unshift(landLayer(colors[1].toLowerCase(), role, true));
			});
		}
		if (/\blegendary\b/i.test(typeLine) && typeof makeM15FrameByLetter === 'function') {
			var crownColor = colors.length === 2 ? colors[0] : colors.length === 1 ? colors[0] : colors.length ? 'M' : 'L';
			frames.unshift(makeM15FrameByLetter(crownColor,'Crown Border Cover'));
			frames.unshift(makeM15FrameByLetter(crownColor,'Crown'));
			if (colors.length === 2) frames.unshift(makeM15FrameByLetter(colors[1],'Crown',true));
		}
		var symbol = basicLandSymbol(typeLine, result.fields.name);
		if (symbol && !String(card.text.rules?.text || '').trim()) {
			var rules = card.text.rules;
			var bounds = {x:0.3267,y:0.6491,width:0.3474,height:0.2496};
			if (rules && [rules.x,rules.y,rules.width,rules.height].every(Number.isFinite)) {
				var factor = Math.min(rules.width / bounds.width, rules.height / bounds.height, 1);
				bounds.width *= factor;
				bounds.height *= factor;
				bounds.x = rules.x + (rules.width - bounds.width)/2;
				bounds.y = rules.y + (rules.height - bounds.height)/2;
			}
			frames.unshift({name:'Basic Land Watermark',src:'/img/frames/m15/basics/'+symbol.toLowerCase()+'.png',masks:[],bounds:bounds});
		}
		await restoreCapturedFrames(frames);
		result.card.csvImport.resolvedFrameType='Regular Lands';
		result.card.csvImport.frameColors=colors;
		return 'Regular Lands';
	}

	function transformFrameLetter(fields) {
		var colors = parseFrameColors(fields.color, fields.colorIdentity,
			(card.text.mana && card.text.mana.text) || '');
		var typeLine = String((card.text.type && card.text.type.text) || '');
		if (typeLine.toLowerCase().includes('land')) {
			if (!colors.length) {
				return 'L';
			}
			return colors.length > 2 ? 'ML' : colors[0] + 'L';
		}
		if (!colors.length && typeLine.toLowerCase().includes('vehicle')) {
			return 'V';
		}
		if (typeLine.toLowerCase().includes('artifact')) {
			return 'A';
		}
		if (colors.length >= 2) {
			return 'M';
		}
		return colors[0] || 'C';
	}

	function transformPTLetter(fields) {
		var colors = parseFrameColors(fields.color, fields.colorIdentity,
			(card.text.mana && card.text.mana.text) || '');
		var typeLine = String((card.text.type && card.text.type.text) || '').toLowerCase();
		if (!colors.length && typeLine.includes('vehicle')) {
			return 'V';
		}
		if (!colors.length && typeLine.includes('artifact')) {
			return 'A';
		}
		if (colors.length >= 2) {
			return 'M';
		}
		return colors[0] || 'A';
	}

	function transformTextDefinitions(face, reversePT) {
		var back = face === 'back';
		var definitions = {
			mana: {name:'Mana Cost', text:'', y:0.0613, width:0.9292, height:71/2100, oneLine:true, size:71/1638, align:'right', shadowX:-0.001, shadowY:0.0029, manaCost:true, manaSpacing:0},
			title: {name:'Title', text:'', x:back ? 0.0854 : 0.16, y:0.0522, width:0.7547, height:0.0543, oneLine:true, font:'belerenb', size:0.0381},
			type: {name:'Type', text:'', x:0.0854, y:0.5664, width:0.8292, height:0.0543, oneLine:true, font:'belerenb', size:0.0324},
			rules: {name:'Rules Text', text:'', x:0.086, y:0.6303, width:0.828, height:0.2875, size:0.0362},
			pt: {name:'Power/Toughness', text:'', x:0.7928, y:0.902, width:0.1367, height:0.0372, size:0.0372, font:'belerenbsc', oneLine:true, align:'center'}
		};
		if (!back) {
			definitions.reminder = {name:'Reverse PT', text:reversePT || '', x:0.086, y:0.842, width:0.838, height:0.0362, size:0.0291, oneLine:true, color:'#666', align:'right', font:'belerenbsc'};
		} else {
			definitions.title.color = 'white';
			definitions.type.color = 'white';
			definitions.pt.color = 'white';
		}
		return definitions;
	}

	function replaceLiveTextObjects(definitions, values, keepCustom) {
		card.text = card.text || {};
		var standardKeys = ['mana', 'title', 'type', 'rules', 'reminder', 'pt'];
		standardKeys.forEach(function (key) {
			if (!hasOwn(definitions, key) && hasOwn(card.text, key)) {
				delete card.text[key];
			}
		});
		Object.keys(definitions).forEach(function (key) {
			var definition = JSON.parse(JSON.stringify(definitions[key]));
			if (hasOwn(values || {}, key)) {
				definition.text = values[key];
			}
			if (card.text[key]) {
				Object.keys(card.text[key]).forEach(function (property) {
					delete card.text[key][property];
				});
				Object.assign(card.text[key], definition);
			} else {
				card.text[key] = definition;
			}
		});
		if (!keepCustom) {
			Object.keys(card.text).forEach(function (key) {
				if (!hasOwn(definitions, key)) {
					delete card.text[key];
				}
			});
		}
	}

	function applyTransformLayout(result) {
		var face = result.transformFace;
		var values = {};
		Object.keys(result.card.text || {}).forEach(function (key) {
			values[key] = result.card.text[key].text || '';
		});
		var reversePT = result.reversePT || '';
		var definitions = transformTextDefinitions(face, reversePT);
		var modal = requestedFramePack(result.fields, 'modalregular');
		if (modal) {
			var back = face === 'back';
			definitions.title.x=.1614;
			definitions.title.width=.7534;
			definitions.rules.height=726/2814;
			delete definitions.reminder;
			var other = back ? result.sourceResult?.fields : result.sourceResult?.alternateFields;
			var otherType = String(other ? assembleTypeLine(other) : '').split(/\s+[—–-]\s+/)[0].replace(/^Legendary\s+/i,'');
			var otherReminder = other ? (other.manaCost || assemblePowerToughness(other,false)) : '';
			definitions.flipsideType={name:'Flipside Type',text:otherType,x:.068,y:.892,width:.364,height:.0391,size:.0234,color:back?'black':'white',oneLine:true,font:'belerenb'};
			definitions.flipSideReminder={name:'Flipside Text',text:otherReminder,x:.068,y:.892,width:.364,height:.0391,size:.0258,color:back?'black':'white',oneLine:true,align:'right'};
		}
		Object.keys(result.card.text || {}).forEach(function (key) {
			if (!hasOwn(definitions, key) && !['mana', 'title', 'type', 'rules', 'reminder', 'pt'].includes(key)) {
				definitions[key] = JSON.parse(JSON.stringify(result.card.text[key]));
			}
		});
		replaceLiveTextObjects(definitions, values, true);
		if (face === 'front' && card.text.reminder) {
			card.text.reminder.text = reversePT;
		}
		card.version = modal ? 'modalRegular' : face === 'front' ? 'm15TransformFront' : 'm15TransformBackNew';
		card.artBounds = {x:0.0767, y:0.1129, width:0.8476, height:0.4429};
		card.setSymbolBounds = {x:0.9213, y:0.5910, width:0.12, height:0.0410, vertical:'center', horizontal:'right'};
		card.watermarkBounds = {x:0.5, y:0.7762, width:0.75, height:0.2305};
		activeTransformLayout = true;
	}

	function restoreTemplateTextLayout(result) {
		if (!activeTransformLayout) {
			return;
		}
		var definitions = JSON.parse(JSON.stringify(result.card.text || {}));
		var values = {};
		Object.keys(definitions).forEach(function (key) {
			values[key] = definitions[key].text || '';
		});
		replaceLiveTextObjects(definitions, values, false);
		activeTransformLayout = false;
	}

	async function applyTransformFrame(result) {
		var face = result.transformFace;
		var front = face === 'front';
		var frameLetter = transformFrameLetter(result.fields);
		var ptText = String((card.text.pt && card.text.pt.text) || '').trim();
		var modal = requestedFramePack(result.fields, 'modalregular');
		var basePath = modal ? '/img/frames/modal/regular/' + (front ? '' : 'back/') + frameLetter.toLowerCase() + '.png' : front ?
			'/img/frames/m15/transform/regular/front' + frameLetter + '.png' :
			'/img/frames/m15/transform/regular/new/back' + frameLetter + '.png';
		var frames = [{
			name: modal ? (front ? 'Modal Frame (Front)' : 'Modal Frame (Back)') : front ? 'Transform Front Frame' : 'Transform Back Frame',
			src: basePath,
			masks: []
		}];
		if (modal) {
			var colors = parseFrameColors(result.fields.color,result.fields.colorIdentity,card.text.mana?.text);
			var typeLine = String(card.text.type?.text || '');
			var folder = '/img/frames/modal/regular/' + (front ? '' : 'back/');
			function modalAccent(color, role, right) {
				var maskName = role === 'Pinline' ? 'pinline' : role === 'Rules' ? 'textbox' : 'title';
				var masks = [{name:role,src:'/img/frames/modal/regular/'+maskName+'.svg'}];
				if (right) masks.push({name:'Right Half',src:'/img/frames/maskRightHalf.png'});
				return {name:color+' Modal '+role+(front?' (Front)':' (Back)'),src:folder+color.toLowerCase()+'.png',masks:masks};
			}
			if (colors.length === 2 && !/\bland\b/i.test(typeLine)) {
				['Pinline','Rules'].forEach(function(role) {
					frames.unshift(modalAccent(colors[0],role,false));
					frames.unshift(modalAccent(colors[1],role,true));
				});
			}
		}
		if (ptText) {
			var ptLetter = transformPTLetter(result.fields);
			frames.unshift({
				name: 'Power/Toughness',
				src: front ?
					'/img/frames/m15/regular/m15PT' + ptLetter + '.png' :
					'/img/frames/m15/transform/regular/pt' + ptLetter + '.png',
				bounds: {x:0.7573, y:0.8848, width:0.188, height:0.0733},
				masks: []
			});
		}
		if (!modal) frames.unshift({
			name: front ? 'Transform Front Icon' : 'Transform Back Icon',
			src: '/img/frames/m15/transform/icons/default.png',
			bounds: front ?
				{x:0.0594, y:0.0505, width:0.0734, height:0.0524} :
				{x:1744/2010, y:0.0505, width:0.0734, height:0.0524},
			masks: []
		});

		if(window.TemplateThemes)await TemplateThemes.apply({...card,frames},result.fields,result.warnings);
		await waitForFrameImages(async function () {
			card.frames = frames;
			var frameList = document.querySelector('#frame-list');
			if (frameList) {
				frameList.innerHTML = '';
			}
			for (var frame of frames.slice().reverse()) {
				await addFrame([], frame);
			}
		});

		var resolvedFrameType = modal ? (front ? 'Modal Regular Front' : 'Modal Regular Back') : front ? 'Transform Regular Front' : 'Transform Regular Back';
		result.card.csvImport.resolvedFrameType = resolvedFrameType;
		result.card.csvImport.frameColors = parseFrameColors(result.fields.color,
			result.fields.colorIdentity, (card.text.mana && card.text.mana.text) || '');
		var requestedType = resolveFrameType(result.fields.frameType, result.fields.frameVariant);
		if (requestedType && !['M15Regular-1', 'M15RegularNew'].includes(requestedType)) {
			result.warnings.push('Transform cards currently use the regular M15 transform frame.');
		}
		return resolvedFrameType;
	}

	function collectMappedRow(csvState, rowIndex) {
		var row = csvState.rows[rowIndex];
		var fields = {};
		var metadata = {};
		var textboxes = {};
		var templateFields = {},frontTemplateFields={},altTemplateFields={};
		var imageFields = {};
		var features = {};
		var templateName=String(row[csvState.mappings.indexOf('field:template')]||'').trim();
		var dungeonRow=/embark|dungeon/i.test(templateName)||(!/stage|take[ -]?point|boss/i.test(templateName)&&csvState.mappings.some(function(target,i){return target==='field:dungeonRooms'&&String(row[i]||'').trim();}));

		csvState.mappings.forEach(function (target, columnIndex) {
			var value = row[columnIndex] === undefined ? '' : String(row[columnIndex]);
			var header = csvState.headers[columnIndex];
			if(dungeonRow){
				var combined=String(header).toLowerCase().replace(/[^a-z0-9]/g,'');
				if(combined==='ability4bossability'&&target==='field:altAbility1')target='field:ability4';
				if(combined==='ability5lootbox'&&target==='alttemplatefield:prototype rules')target='field:ability5';
			}

			if (target === 'ignore') {
				return;
			}
			if (target === 'metadata') {
				metadata[header] = value;
				return;
			}
			if (target.indexOf('field:') === 0) {
				fields[target.substring(6)] = value;
				return;
			}
			if (target.indexOf('feature:') === 0 || target.indexOf('textboxprop:') === 0) {
				features[target] = value;
				return;
			}
			if (target.indexOf('imagefield:') === 0) {
				imageFields[target.substring('imagefield:'.length)] = value;
				return;
			}
			if(target.indexOf('fronttemplatefield:')===0||target.indexOf('alttemplatefield:')===0){var faceFields=target.startsWith('front')?frontTemplateFields:altTemplateFields;var faceLabel=target.substring(target.indexOf(':')+1);(faceFields[faceLabel] ||= []).push(value.trim());return;}
			if (target.indexOf('templatefield:') === 0) {
				var label=target.substring(14);
				(templateFields[label] ||= []).push(value.trim());
				return;
			}
			if (target.indexOf('textbox:') === 0) {
				var textboxKey = target.substring(8);
				if (!textboxes[textboxKey]) {
					textboxes[textboxKey] = [];
				}
				if (value.trim()) {
					textboxes[textboxKey].push(value);
				}
			}
		});

		return {
			fields: fields,
			metadata: metadata,
			textboxes: textboxes,
			templateFields: templateFields,frontTemplateFields:frontTemplateFields,altTemplateFields:altTemplateFields,
			imageFields: imageFields,
			features: features,
			sourceRow: rowIndex + 2
		};
	}

	// Some sheets put Aura and Equipment in Card Type 2. Move only
	// those matching subtypes across the separator, keeping other types intact.
	function normalizeAttachmentType(line) {
		if (!line || !/\b(?:Aura|Equipment)\b/i.test(line)) return line;
		var parts = line.split(/\s*(?:—|–|\{-\})\s*|\s+-\s*/);
		var types = parts.shift().trim().split(/\s+/);
		var moved = types.filter(function (word) {
			var parent = /^Aura$/i.test(word) ? 'enchantment' : /^Equipment$/i.test(word) ? 'artifact' : '';
			return parent && types.some(type => type.toLowerCase() === parent);
		});
		if (!moved.length) return line;
		var subtypes = moved.concat(parts.join(' ').trim().split(/\s+/)).filter(Boolean);
		return types.filter(type => !moved.includes(type)).join(' ') + ' — ' +
			subtypes.filter((word,i) => !moved.some(m => m.toLowerCase() === word.toLowerCase()) ||
				subtypes.findIndex(other => other.toLowerCase() === word.toLowerCase()) === i).join(' ');
	}

	function assembleTypeLine(fields) {
		if (hasOwn(fields, 'typeLine')) {
			return normalizeAttachmentType(fields.typeLine);
		}

		var supertypes = ['supertype1', 'supertype2', 'supertype3'].map(function (key) {
			return fields[key] || '';
		}).filter(Boolean);
		var cardTypes = ['cardType1', 'cardType2', 'cardType3'].map(function (key) {
			return fields[key] || '';
		}).filter(Boolean);
		var subtypes = ['subtype1', 'subtype2', 'subtype3'].map(function (key) {
			return fields[key] || '';
		}).filter(Boolean);

		var mainTypes = supertypes.concat(cardTypes).join(' ').trim();
		if (subtypes.length) {
			return normalizeAttachmentType(mainTypes + (mainTypes ? ' — ' : '') + subtypes.join(' '));
		}
		return normalizeAttachmentType(mainTypes);
	}

	function assembleRules(fields, alternate) {
		var prefix = alternate ? 'altAbility' : 'ability';
		var flavorKey = alternate ? 'altFlavorText' : 'flavorText';
		var paragraphs = [1, 2, 3, 4].map(function (number) {
			return fields[prefix + number] || '';
		}).filter(function (value) {
			return String(value).trim() !== '';
		});
		var result = paragraphs.join('\n');
		var flavor = fields[flavorKey] || '';
		if (String(flavor).trim()) {
			result += (result ? '' : '') + '{flavor}' + flavor;
		}
		return result;
	}

	function assemblePowerToughness(fields, alternate) {
		var powerKey = alternate ? 'altPower' : 'power';
		var toughnessKey = alternate ? 'altToughness' : 'toughness';
		var power = fields[powerKey] || '';
		var toughness = fields[toughnessKey] || '';
		return power || toughness ? power + '/' + toughness : '';
	}

	function setTextbox(cardData, key, value, warnings) {
		var field=cardData.text?.[key];
		if(!field && window.CanvasDesignTools?.standardTextKey){
			// Legacy projects may already have renamed custom labels but still
			// carry generated keys. Only bind a unique recognized custom field.
			var matches=Object.entries(cardData.text||{}).filter(([candidate,text])=>text.customField && (text.sectionField===key || CanvasDesignTools.standardTextKey(text.csvFieldLabel||text.name)===key));
			if(matches.length===1)field=matches[0][1];
			else if(matches.length>1){
				if(String(value||'').trim())warnings.push('Multiple custom fields match standard text field "'+key+'"; assign one standard field.');
				return;
			}
		}
		if (!field) {
			if (String(value || '').trim()) {
				warnings.push('The selected template does not contain the text field "' + key + '".');
			}
			return;
		}
		field.text = normalizeCardTextWhitespace(value);
	}

	function numberedAbilityFieldIndex(key, textbox) {
		var name = String((textbox && textbox.name) || '').trim();
		var match = name.match(/^Ability\s+(\d+)$/i) ||
			name.match(/^Rules(?:\s+Text)?\s+(\d+)$/i) ||
			name.match(/^(\d+)\s*-\s*Text$/i);
		if (match) {
			return Number(match[1]);
		}
		match = String(key).match(/^level(\d+)c$/i) || String(key).match(/^ability(\d+)$/i);
		if (match) {
			return Number(match[1]) + 1;
		}
		return 0;
	}

	function numberedAbilityTargets(cardData) {
		var targets = {};
		Object.keys((cardData && cardData.text) || {}).forEach(function (key) {
			var number = numberedAbilityFieldIndex(key, cardData.text[key]);
			if (number >= 1 && number <= 4 && !targets[number]) {
				targets[number] = key;
			}
		});
		if (!targets[1] && cardData.text && cardData.text.levelup &&
			(targets[2] || targets[3] || targets[4])) {
			targets[1] = 'levelup';
		}
		if(!targets[1]&&cardData.text?.rules&&(targets[2]||targets[3]||targets[4]))targets[1]='rules';
		return targets;
	}

	function applyAbilityFields(cardData, fields, warnings) {
		if(window.DungeonModules?.applyCsvRooms(cardData,fields,warnings))return;
		if (!isMapped(fields, ['ability1', 'ability2', 'ability3', 'ability4', 'flavorText'])) {
			return;
		}
		var targets = numberedAbilityTargets(cardData);
		if (!Object.keys(targets).length) {
			setTextbox(cardData, 'rules', assembleRules(fields, false), warnings);
			return;
		}

		var lastTarget = 0;
		for (var number = 1; number <= 4; number++) {
			var fieldKey = 'ability' + number;
			var value = fields[fieldKey] || '';
			if (targets[number]) {
				setTextbox(cardData, targets[number], value, warnings);
				if (String(value).trim()) {
					lastTarget = number;
				}
			} else if (hasOwn(fields, fieldKey) && String(value).trim()) {
				warnings.push('The selected template does not contain a numbered rules field for Ability ' + number + '.');
			}
		}

		var flavor = fields.flavorText || '';
		if (String(flavor).trim()) {
			var flavorTarget = targets[lastTarget] || targets[1] || targets[2] || targets[3] || targets[4];
			if (flavorTarget) {
				var current = String(cardData.text[flavorTarget].text || '');
				cardData.text[flavorTarget].text = current + '{flavor}' + flavor;
			} else {
				warnings.push('The selected template does not contain a rules field for Flavor Text.');
			}
		}
	}

	// Take Point is a Prototype-derived layout; 'rules2' is its main rules box.
	function takePointTextFields(cardData, fields) {
		var entries = Object.entries(cardData.text || {});
		var prototypes = entries.filter(function (entry) {
			var field=entry[1];
			return !field.hidden && (entry[0]==='prototype' || field.sectionField==='prototype' ||
				normalizeFrameValue(field.csvFieldLabel || field.name)==='takepoint');
		});
		var named = /^takepoint(?:template)?(?:responsive)?$/i.test(normalizeFrameValue(fields.template));
		var keyword = prototypes.some(function (entry) {return /^\s*Take Point\b/i.test(String(entry[1].text || ''));});
		if (!named && !keyword) return null;
		var mainRulesKey = cardData.text?.rules && !cardData.text.rules.hidden ? 'rules' :
			cardData.text?.rules2 && !cardData.text.rules2.hidden ? 'rules2' : '';
		return {prototypeKey:prototypes.length===1 ? prototypes[0][0] : '',rulesKey:mainRulesKey};
	}

	function applyCoreFields(cardData, mapped, warnings) {
		var fields = mapped.fields;

		// Initiative's only bar is above the rules box. Older packs call it title.
		var initiative = cardData.version === 'tokenInitiative';
		if (initiative && cardData.text.title) {
			cardData.text.type = cardData.text.type || cardData.text.title;
			cardData.text.type.name = 'Type';
			delete cardData.text.title;
		}
		if (hasOwn(fields, 'name')) {
			setTextbox(cardData, initiative ? 'type' : 'title', fields.name, warnings);
		}
		if (hasOwn(fields, 'manaCost')) {
			setTextbox(cardData, 'mana', fields.manaCost, warnings);
		}
		if (!initiative && isMapped(fields, ['typeLine', 'supertype1', 'supertype2', 'supertype3', 'cardType1', 'cardType2', 'cardType3', 'subtype1', 'subtype2', 'subtype3'])) {
			setTextbox(cardData, 'type', assembleTypeLine(fields), warnings);
		}
		var takePointLayout = takePointTextFields(cardData,fields);
		if (takePointLayout) {
			// Ability and Ability 2 are independent textboxes; Ability 3 is
			// reserved exclusively for the optional short reminder fallback.
			if (!takePointLayout.prototypeKey) warnings.push('The selected template does not contain a unique Take Point ability field.');
			else if (hasOwn(fields,'ability1')) setTextbox(cardData,takePointLayout.prototypeKey,fields.ability1,warnings);
			if (!takePointLayout.rulesKey) warnings.push('The selected template does not contain a Take Point main rules field.');
			else if (isMapped(fields,['ability2','flavorText'])) {
				setTextbox(cardData,takePointLayout.rulesKey,assembleRules({ability1:fields.ability2,flavorText:fields.flavorText},false),warnings);
			}
		} else applyAbilityFields(cardData, fields, warnings);
		if (isMapped(fields, ['power', 'toughness'])) {
			setTextbox(cardData, 'pt', assemblePowerToughness(fields, false), warnings);
		}
		if (hasOwn(fields, 'loyalty')) {
			setTextbox(cardData, 'loyalty', fields.loyalty, warnings);
		}
		if (hasOwn(fields, 'defense')) {
			setTextbox(cardData, 'defense', fields.defense, warnings);
		}

		if (hasOwn(fields, 'altName')) {
			setTextbox(cardData, 'title2', fields.altName, warnings);
		}
		if (hasOwn(fields, 'altManaCost')) {
			setTextbox(cardData, 'mana2', fields.altManaCost, warnings);
		}
		if (hasOwn(fields, 'altTypeLine')) {
			setTextbox(cardData, 'type2', normalizeAttachmentType(fields.altTypeLine), warnings);
		}
		if (!takePointLayout && isMapped(fields, ['altAbility1', 'altAbility2', 'altAbility3', 'altAbility4', 'altFlavorText'])) {
			setTextbox(cardData, 'rules2', assembleRules(fields, true), warnings);
		}
		if (isMapped(fields, ['altPower', 'altToughness'])) {
			setTextbox(cardData, 'pt2', assemblePowerToughness(fields, true), warnings);
		}
	}

	function applyCustomTextboxes(cardData, mapped, warnings) {
		Object.keys(mapped.textboxes).forEach(function (key) {
			var values = mapped.textboxes[key];
			if (!cardData.text || !cardData.text[key]) {
				warnings.push('The custom mapping target "' + key + '" is not present in the selected template.');
				return;
			}
			var customText = values.join('\n');
			if (cardData.text[key].customField) {
				cardData.text[key].text = customText;
				return;
			}
			var existingText = cardData.text[key].text || '';
			cardData.text[key].text = [existingText, customText].filter(function (value) {
				return String(value).trim() !== '';
			}).join('\n');
		});
	}

	function removeCustomTemplateFields(cardData) {
		cardData.text = cardData.text || {};
		Object.keys(cardData.text).forEach(function (key) {
			if (cardData.text[key] && cardData.text[key].customField) {
				delete cardData.text[key];
			}
		});
		cardData.frames = (cardData.frames || []).filter(function (frame) {
			return !frame.csvImageFieldKey;
		});
	}

	function applyCollectorFields(cardData, fields) {
		if (hasOwn(fields, 'collectorNumber')) {
			cardData.infoNumber = fields.collectorNumber;
		}
		if (hasOwn(fields, 'rarity')) {
			cardData.infoRarity = String(fields.rarity || '').trim().substring(0, 1).toUpperCase();
		}
		if (hasOwn(fields, 'setCode')) {
			cardData.infoSet = String(fields.setCode || '').trim().toUpperCase();
		}
		if (hasOwn(fields, 'language')) {
			cardData.infoLanguage = String(fields.language || '').trim().toUpperCase();
		}
		if (hasOwn(fields, 'year')) {
			cardData.infoYear = fields.year;
		}
		if (hasOwn(fields, 'artist')) {
			cardData.infoArtist = fields.artist;
		}
	}

	function resolvePrimaryTemplate(fields) {
		var name = String(fields.template || '').trim();
		var stock = CSVImporter.stockTemplate(name);
		if (stock) {
			if (stock.face === 'back') throw Error('A back-only frame belongs in Alt Template.');
			if (String((fields.frameType || '') + (fields.frameVariant || '')).trim()) throw Error('Template cannot be combined with Frame Type/Variant.');
			fields.frameType = stock.frameType;
			fields.frameVariant = stock.frameVariant || '';
			fields.template = '';
		} else if (name) {
			fields.template = CSVImporter.savedTemplateName(name) || name;
		}
		return fields;
	}

	function alternateFaceFields(fields) {
		var alternate = Object.assign({}, fields);
		alternate.name = fields.altName || fields.name || '';
		alternate.color = fields.altColor || (hasOwn(fields,'altColorIdentity') ? '' : fields.color) || '';
		// A mapped alternate identity is face-specific, including explicit colorlessness.
		alternate.colorIdentity = fields.altColorIdentity || (fields.altColor ? '' : hasOwn(fields,'altColorIdentity') ? '' : fields.colorIdentity) || '';
		alternate.manaCost = fields.altManaCost || '';
		var altTypes={};for(const key of ['supertype1','supertype2','supertype3','cardType1','cardType2','cardType3','subtype1','subtype2','subtype3']){var altKey='alt'+key[0].toUpperCase()+key.slice(1);if(hasOwn(fields,altKey))altTypes[key]=fields[altKey];delete alternate[key];}
		alternate.typeLine=hasOwn(fields,'altTypeLine')?fields.altTypeLine:Object.keys(altTypes).length?assembleTypeLine(altTypes):fields.typeLine||'';
		alternate.template=fields.altTemplate||fields.template||'';
		if (fields.altTemplate) {
			var stock = CSVImporter.stockTemplate(fields.altTemplate);
			if (stock) {
				if (stock.face === 'front') throw Error('A front-only frame belongs in Template.');
				alternate.template = '';
				alternate.frameType = stock.frameType;
				alternate.frameVariant = stock.frameVariant || '';
			} else {
				alternate.template = CSVImporter.savedTemplateName(fields.altTemplate) || fields.altTemplate;
				delete alternate.frameType;
				delete alternate.frameVariant;
			}
			alternate.orientation = fields.altOrientation || '';
		} else if (hasOwn(fields,'altOrientation')) alternate.orientation=fields.altOrientation;
		alternate.ability1 = fields.altAbility1 || '';
		alternate.ability2 = fields.altAbility2 || '';
		alternate.ability3 = fields.altAbility3 || '';
		alternate.ability4 = fields.altAbility4 || '';
		alternate.flavorText = fields.altFlavorText || '';
		alternate.power = fields.altPower || '';
		alternate.toughness = fields.altToughness || '';
		alternate.artFile = fields.altArtFile || '';
		alternate.artUrl = fields.altArtUrl || '';
		alternate.artist = String(fields.altArtist || '').trim() || String(fields.artist || '').trim();
		Object.keys(alternate).forEach(function (key) {
			if (key.indexOf('alt') === 0) {
				delete alternate[key];
			}
		});
		return alternate;
	}

	function primaryFaceFields(fields, separateFaces) {
		if (!separateFaces) {
			return fields;
		}
		var primary = Object.assign({}, fields);
		Object.keys(primary).forEach(function (key) {
			if (key.indexOf('alt') === 0) {
				delete primary[key];
			}
		});
		return primary;
	}

	function buildCard(rowIndex) {
		var csvState = CSVImporter.getState();
		var mapped = collectMappedRow(csvState, rowIndex);
		resolvePrimaryTemplate(mapped.fields);
		// The production spreadsheet uses Ability 2 for an ordinary modal DFC's back rules,
		// while custom Stage and Embark layouts retain their numbered ability fields.
		if (parseBoolean(mapped.fields.transform) && (tokenPack(resolveFrameType(mapped.fields.frameType,mapped.fields.frameVariant)) ||
			(!mapped.fields.template && !mapped.fields.frameType && /^token/i.test(templateCard?.version || '')) ||
			requestedFramePack(mapped.fields,'modalregular') ||
			['transform','transformregular','transformregularfront'].some(function (key) {return requestedFramePack(mapped.fields,key);})) &&
			!String(mapped.fields.altAbility1 || '').trim() && String(mapped.fields.ability2 || '').trim()) {
			mapped.fields.altAbility1 = mapped.fields.ability2;
			delete mapped.fields.ability2;
		}
		var requestedTemplate = String(mapped.fields.template || '').trim();
		if(String(mapped.fields.altTemplate||'').trim()&&!parseBoolean(mapped.fields.transform))throw Error('Alt Template requires Transform = TRUE.');
		var hasBuiltInFrameRequest = !!String((mapped.fields.frameType || '') + (mapped.fields.frameVariant || '')).trim();
		if (!templateCard && !requestedTemplate && !hasBuiltInFrameRequest) {
			throw new Error('Provide Frame Type/Frame Variant in the CSV, name a saved Frame Designer project in Template, or capture an optional fallback card.');
		}
		var baseCard = templateCard || {text:{}, frames:[], artSource:'/img/blank.png'};
		var transform = parseBoolean(mapped.fields.transform);
		var flip = parseBoolean(mapped.fields.flip);
		var separateFaces = transform;
		var usesTemplateFields = !!requestedTemplate || !!mapped.fields.altTemplate || !hasBuiltInFrameRequest;
		var builtCard = cloneSerializableCard(baseCard);
		var warnings = [];
		var primaryFields = primaryFaceFields(mapped.fields, separateFaces);
		var primaryMapped = {fields: primaryFields, textboxes: mapped.textboxes};

		if (!requestedTemplate && !hasBuiltInFrameRequest) {
			applyCoreFields(builtCard, primaryMapped, warnings);
			applyCustomTextboxes(builtCard, primaryMapped, warnings);
			applyCollectorFields(builtCard, primaryFields);
		}

		var csvImport = {
			sourceRow: mapped.sourceRow,
			chunk: mapped.fields.chunk || '',
			cardId: mapped.fields.cardId || '',
			frameType: mapped.fields.frameType || '',
			frameVariant: mapped.fields.frameVariant || '',
			orientation: mapped.fields.orientation || '',
			template: requestedTemplate,
			outputFilename: mapped.fields.outputFilename || '',
			transform: transform,
			flip: flip,
			color: mapped.fields.color || '',
			colorIdentity: mapped.fields.colorIdentity || '',
			metadata: mapped.metadata
		};
		builtCard.csvImport = JSON.parse(JSON.stringify(csvImport));

		var alternateCard = null;
		var alternateFields = null;
		if (separateFaces) {
			alternateFields = alternateFaceFields(mapped.fields);
			alternateCard = cloneSerializableCard(baseCard);
			var alternateMapped = {fields: alternateFields, textboxes: mapped.textboxes};
			if (!requestedTemplate && !hasBuiltInFrameRequest) {
				applyCoreFields(alternateCard, alternateMapped, warnings);
				applyCustomTextboxes(alternateCard, alternateMapped, warnings);
				applyCollectorFields(alternateCard, alternateFields);
			}
			alternateCard.csvImport = JSON.parse(JSON.stringify(csvImport));
			alternateCard.csvImport.face = 'back';
			alternateCard.csvImport.template=alternateFields.template;
			alternateCard.csvImport.color=alternateFields.color;
			alternateCard.csvImport.colorIdentity=alternateFields.colorIdentity;
			alternateCard.csvImport.orientation=alternateFields.orientation||'';
			if (transform && !String(mapped.fields.altName || mapped.fields.altTypeLine ||
				mapped.fields.altAbility1 || mapped.fields.altAbility2 || mapped.fields.altAbility3 ||
				mapped.fields.altAbility4 || mapped.fields.altFlavorText ||
				mapped.fields.altPower || mapped.fields.altToughness || '').trim()) {
				warnings.push('Transform is true, but the alternate-face text fields are blank.');
			}
		}

		return {
			card: builtCard,
			alternateCard: alternateCard,
			fields: primaryFields,
			alternateFields: alternateFields,
			textboxes: JSON.parse(JSON.stringify(mapped.textboxes)),
			templateFields: mapped.templateFields,frontTemplateFields:mapped.frontTemplateFields,altTemplateFields:mapped.altTemplateFields,
			imageFields: usesTemplateFields ? Object.assign({}, mapped.imageFields) : {},
			features: Object.assign({}, mapped.features),
			warnings: warnings,
			transform: transform,
			flip: flip
		};
	}

	function renderResultForFace(result, face) {
		if (face === 'back') {
			if (!result.transform || !result.alternateCard) {
				throw new Error('The selected row is not a Transform card.');
			}
			return {
				card: cloneSerializableCard(result.alternateCard),
				fields: Object.assign({}, result.alternateFields),
				textboxes: JSON.parse(JSON.stringify(result.textboxes || {})),
			templateFields: Object.assign({},result.templateFields||{},result.altTemplateFields||{}),
				imageFields: Object.assign({}, result.imageFields),
				features: Object.assign({}, result.features),
				warnings: result.warnings.slice(),
				transformFace: 'back',
				reversePT: '',
				sourceResult: result
			};
		}
		return {
			card: cloneSerializableCard(result.card),
			fields: Object.assign({}, result.fields),
			textboxes: JSON.parse(JSON.stringify(result.textboxes || {})),
			templateFields: Object.assign({},result.templateFields||{},result.frontTemplateFields||{}),
			imageFields: Object.assign({}, result.imageFields),
			features: Object.assign({}, result.features),
			warnings: result.warnings.slice(),
			transformFace: result.transform ? 'front' : '',
			reversePT: result.transform && result.alternateCard && result.alternateCard.text.pt ?
				result.alternateCard.text.pt.text || '' : '',
			sourceResult: result
		};
	}


	async function applyNamedProjectTemplate(result) {
		var templateName = String(result.fields.template || '').trim();
		if (!templateName) {
			return '';
		}
		if (!window.FrameProjectStore || typeof FrameProjectStore.getProjectCardByName !== 'function') {
			throw new Error('Frame Designer projects are not available yet. Reload the page and try again.');
		}
		var cacheKey = templateName.toLowerCase();
		if (!namedTemplateCache[cacheKey]) {
			namedTemplateCache[cacheKey] = await FrameProjectStore.getProjectCardByName(templateName);
		}
		if (!namedTemplateCache[cacheKey]) {
			throw new Error('Saved frame project "' + templateName + '" was not found.');
		}

		var selectedTemplate = cloneSerializableCard(namedTemplateCache[cacheKey]);
		// Custom reference projects use the token layout but have arbitrary project names.
		if (/^token/i.test(selectedTemplate.version || '') && result.transformFace && selectedTemplate.text?.rules) {
			var back = result.sourceResult.alternateFields || {};
			if (!String(back.ability1 || '').trim() && result.sourceResult.fields.ability2?.trim()) {
				if (result.transformFace === 'back') result.fields.ability1 = result.sourceResult.fields.ability2;
				else delete result.fields.ability2;
			}
			// Empty mapped columns must not erase a saved reminder card's own rules.
			if (result.transformFace === 'back' && !assembleRules(result.fields,false).trim() && selectedTemplate.text.rules.text)
				result.fields.ability1 = selectedTemplate.text.rules.text;
		}
		var mapped = {
			fields: result.fields,
			textboxes: result.textboxes || {}
		};
		applyCoreFields(selectedTemplate, mapped, result.warnings);
		applyCustomTextboxes(selectedTemplate, mapped, result.warnings);
		applyCollectorFields(selectedTemplate, result.fields);
		selectedTemplate.csvImport = JSON.parse(JSON.stringify(result.card.csvImport || {}));
		window.TemplateThemes?.mapFields(selectedTemplate,result.templateFields,result.warnings);
		if(window.TemplateThemes)await TemplateThemes.apply(selectedTemplate,result.fields,result.warnings);
		result.card = selectedTemplate;
		result.appliedTemplateName = templateName;
		return templateName;
	}

	function layoutPackForFrameType(frameType) {
		return {
			BorderlessUB: 'Borderless'
		}[frameType] || frameType;
	}

	async function applyBuiltInFrameTemplate(result) {
		if (result.appliedTemplateName) {
			return '';
		}
		var fields = result.fields || {};
		var hasFrameRequest = !!String((fields.frameType || '') + (fields.frameVariant || '')).trim();
		if (!hasFrameRequest) {
			return '';
		}
		var resolvedFrameType = resolveFrameType(fields.frameType, fields.frameVariant);
		if (!resolvedFrameType) {
			throw new Error('Frame Type "' + (fields.frameType || '') + '" with variant "' +
				(fields.frameVariant || '') + '" is not recognized.');
		}
		if (!builtInLayoutCache[resolvedFrameType]) {
			if (typeof loadFrameLayoutTemplateForPack !== 'function') {
				throw new Error('Built-in frame layouts are not ready. Reload the Card Creator and try again.');
			}
			var config = tokenPack(resolvedFrameType) ? {group:'Token-2'} : typeof getFrameTypeConfig === 'function' ? getFrameTypeConfig(resolvedFrameType) : null;
			var layoutLoaded = await loadFrameLayoutTemplateForPack(
				layoutPackForFrameType(resolvedFrameType),
				config ? config.group : ''
			);
			if (!layoutLoaded || !card.text || !Object.keys(card.text).length) {
				throw new Error('The built-in layout for "' + resolvedFrameType + '" could not be loaded.');
			}
			var baseline = cloneSerializableCard(card);
			baseline.frames = [];
			baseline.artSource = '/img/blank.png';
			removeCustomTemplateFields(baseline);
			Object.keys(baseline.text || {}).forEach(function (key) {
				baseline.text[key].text = '';
			});
			builtInLayoutCache[resolvedFrameType] = baseline;
		}
		var selectedLayout = cloneSerializableCard(builtInLayoutCache[resolvedFrameType]);
		var mapped = {
			fields: fields,
			textboxes: result.textboxes || {}
		};
		applyCoreFields(selectedLayout, mapped, result.warnings);
		if (tokenPack(resolvedFrameType)) selectedLayout.frames = tokenLayers(resolvedFrameType, fields, selectedLayout).map(layer =>
			Object.assign({bounds:{x:0,y:0,width:1,height:1}, opacity:100, masks:[]}, layer));
		applyCollectorFields(selectedLayout, fields);
		selectedLayout.csvImport = JSON.parse(JSON.stringify(result.card.csvImport || {}));
		result.card = selectedLayout;
		result.appliedBuiltInLayout = resolvedFrameType;
		return resolvedFrameType;
	}

	function setInputValue(selector, value) {
		var input = document.querySelector(selector);
		if (input) {
			input.value = value === undefined || value === null ? '' : value;
		}
	}

	function setArtFolderStatus(message) {
		var status = document.querySelector('#csv-art-folder-status');
		if (status) {
			status.textContent = message;
		}
	}

	async function selectArtFolder() {
		if (typeof window.showDirectoryPicker !== 'function') {
			setArtFolderStatus('This browser does not support folder selection. Use a current version of Edge or Chrome.');
			return;
		}
		try {
			var selectedHandle = await window.showDirectoryPicker({mode: 'read'});
			artDirectoryHandle = selectedHandle;
			setArtFolderStatus('Selected art folder: ' + selectedHandle.name + '. This permission lasts for this browser session.');
		} catch (error) {
			if (error && error.name === 'AbortError') {
				setArtFolderStatus(artDirectoryHandle ?
					'Folder selection canceled. Still using: ' + artDirectoryHandle.name + '.' :
					'Folder selection canceled. No art folder selected.');
				return;
			}
			console.error('Unable to select the CSV art folder:', error);
			setArtFolderStatus('The art folder could not be opened: ' + (error.message || 'unknown error') + '.');
		}
	}

	function normalizeArtPath(fileName) {
		var normalized = String(fileName || '').trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
		if (!normalized) {
			return [];
		}
		var parts = normalized.split('/').filter(Boolean);
		if (parts.some(function (part) { return part === '.' || part === '..'; })) {
			throw new Error('Art File paths cannot contain "." or ".." folders.');
		}
		return parts;
	}

	async function getSelectedArtFile(fileName) {
		if (!artDirectoryHandle) {
			throw new Error('Select an art folder before using the Art File column.');
		}
		var parts = normalizeArtPath(fileName);
		if (!parts.length) {
			throw new Error('The Art File value is blank.');
		}
		var currentDirectory = artDirectoryHandle;
		for (var index = 0; index < parts.length - 1; index++) {
			currentDirectory = await currentDirectory.getDirectoryHandle(parts[index]);
		}

		var requestedName = parts[parts.length - 1];
		// A caption ending in punctuation (e.g. "Boss Rules Cont.") may
		// produce either Cont.png or Cont..png. Avoid invalid trailing dots.
		var stem = requestedName.replace(/[. ]+$/, '');
		if (!stem) throw new Error('Invalid artwork filename.');
		var candidateNames = [stem];
		if (!/\.[a-z0-9]+$/i.test(stem)) {
			for (var base of new Set([stem, requestedName])) {
				for (var extension of ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.svg']) {
					candidateNames.push(base + extension);
				}
			}
		}

		var lastError = null;
		for (var candidateName of candidateNames) {
			try {
				var fileHandle = await currentDirectory.getFileHandle(candidateName);
				return fileHandle.getFile();
			} catch (error) {
				if (!error || error.name !== 'NotFoundError') {
					throw error;
				}
				lastError = error;
			}
		}
		throw lastError || new DOMException('Artwork file not found.', 'NotFoundError');
	}

	async function resolveMappedArt(fields, fallbackSource) {
		var artUrl = String(fields.artUrl || '').trim();
		if (artUrl) {
			return {
				source: artUrl,
				autoFit: true,
				objectUrl: false,
				label: 'Art URL'
			};
		}

		var artFileName = String(fields.artFile || '').trim();
		if (artFileName) {
			var file;
			try {
				file = await getSelectedArtFile(artFileName);
			} catch (error) {
				if (error && error.name === 'NotFoundError') {
					throw new Error('Art file "' + artFileName + '" was not found in "' + artDirectoryHandle.name + '".');
				}
				throw error;
			}
			if (file.type && file.type.indexOf('image/') !== 0) {
				throw new Error('Art file "' + artFileName + '" is not a recognized image.');
			}
			return {
				source: URL.createObjectURL(file),
				autoFit: true,
				objectUrl: true,
				label: 'Art File: ' + artFileName
			};
		}

		return {
			source: fallbackSource || '/img/blank.png',
			autoFit: false,
			objectUrl: false,
			label: 'Captured template art'
		};
	}

	async function waitForImage(image, label) {
		if (!image) {
			return;
		}
		if (image.complete) {
			if (!image.naturalWidth) {
				throw new Error((label || 'Artwork') + ' could not be loaded.');
			}
			if (typeof image.decode === 'function') {
				try {
					await image.decode();
				} catch (error) {
					throw new Error((label || 'Artwork') + ' could not be decoded.');
				}
			}
			return;
		}
		await new Promise(function (resolve, reject) {
			var cleanup = function () {
				image.removeEventListener('load', loaded);
				image.removeEventListener('error', failed);
			};
			var loaded = function () {
				cleanup();
				resolve();
			};
			var failed = function () {
				cleanup();
				reject(new Error((label || 'Artwork') + ' could not be loaded.'));
			};
			image.addEventListener('load', loaded);
			image.addEventListener('error', failed);
		});
	}

	async function applyMappedArt(result) {
		if (typeof uploadArt !== 'function' || typeof art === 'undefined') {
			return;
		}
		var artStateKeys = ['artX', 'artY', 'artZoom', 'artRotate', 'artSource'];
		if (!result.transformFace || result.appliedTemplateName || tokenFace(result)) {
			artStateKeys.push('artBounds');
		}
		artStateKeys.forEach(function (key) {
			if (hasOwn(result.card, key)) {
				card[key] = JSON.parse(JSON.stringify(result.card[key]));
			}
		});

		// A token reference back may be supplied as "Bosses.png" or "025 Bosses.png".
		// Do not reuse the primary face's artwork when the alternate column is empty.
		if (result.transformFace === 'back' && tokenFace(result) && artDirectoryHandle &&
			!result.fields.artFile?.trim() && !result.fields.artUrl?.trim() &&
			(!result.card.artSource || result.card.artSource.endsWith('/blank.png'))) {
			var name = String(result.fields.name || '').trim();
			var id = String(result.fields.cardId || '').trim();
			if (name && name !== result.sourceResult.fields.name && !/[\\/]/.test(name+id)) {
				for (var candidate of id ? [id+' '+name, name] : [name]) {
					try {
						var match = await getSelectedArtFile(candidate);
						result.fields.artFile = match.name;
						break;
					} catch (error) {
						if (error.name !== 'NotFoundError') throw error;
					}
				}
			}
			if (!result.fields.artFile?.trim()) result.warnings.push('No token back artwork found. Set Alt Art File to the exact filename.');
		}
		var resolvedArt = await resolveMappedArt(result.fields, result.card.artSource);
		var nextObjectUrl = resolvedArt.objectUrl ? resolvedArt.source : '';
		try {
			uploadArt(resolvedArt.source, resolvedArt.autoFit ? 'autoFit' : '');
			await waitForImage(art, resolvedArt.label);
		} catch (error) {
			if (nextObjectUrl) {
				URL.revokeObjectURL(nextObjectUrl);
			}
			throw error;
		}

		if (activeArtObjectUrl && activeArtObjectUrl !== nextObjectUrl) {
			URL.revokeObjectURL(activeArtObjectUrl);
		}
		activeArtObjectUrl = nextObjectUrl;
		result.appliedArt = resolvedArt.label;
		result.appliedArtSource = resolvedArt.source;

		setInputValue('#art-x', scaleX(card.artX) - scaleWidth(card.marginX || 0));
		setInputValue('#art-y', scaleY(card.artY) - scaleHeight(card.marginY || 0));
		setInputValue('#art-zoom', (card.artZoom || 1) * 100);
		setInputValue('#art-rotate', card.artRotate || 0);
	}


	function isDirectImageSource(value) {
		return /^(?:https?:|data:image\/|blob:|\/)/i.test(String(value || '').trim());
	}

	async function resolveMappedImageField(value, label) {
		var requested = String(value || '').trim();
		if (!requested) {
			return {
				source: '/img/blank.png',
				objectUrl: false,
				label: label + ' (blank)'
			};
		}
		if (isDirectImageSource(requested)) {
			return {
				source: requested,
				objectUrl: false,
				label: label + ': ' + requested
			};
		}
		var file;
		try {
			file = await getSelectedArtFile(requested);
		} catch (error) {
			if (error && error.name === 'NotFoundError' && artDirectoryHandle) {
				throw new Error('Image file "' + requested + '" for "' + label + '" was not found in "' + artDirectoryHandle.name + '".');
			}
			if (!artDirectoryHandle) {
				throw new Error('Select an art folder before using the file "' + requested + '" for "' + label + '".');
			}
			throw error;
		}
		if (file.type && file.type.indexOf('image/') !== 0) {
			throw new Error('Image file "' + requested + '" for "' + label + '" is not a recognized image.');
		}
		return {
			source: URL.createObjectURL(file),
			objectUrl: true,
			label: label + ': ' + requested
		};
	}

	async function addMissingImageFieldFrame(templateFrame) {
		if (!templateFrame || typeof addFrame !== 'function') {
			return null;
		}
		var restoredFrame = JSON.parse(JSON.stringify(templateFrame));
		restoredFrame.masks = restoredFrame.masks || [];
		card.frames = card.frames || [];
		card.frames.unshift(restoredFrame);
		await addFrame([], restoredFrame);
		return restoredFrame;
	}

	async function applyMappedImageFields(result) {
		var applied = [];
		var mappings = result.imageFields || {};
		for (var key of Object.keys(mappings)) {
			var frame = (card.frames || []).find(function (item) {
				return item.csvImageFieldKey === key;
			});
			if (!frame) {
				var templateFrame = (result.card.frames || []).find(function (item) {
					return item.csvImageFieldKey === key;
				});
				frame = await addMissingImageFieldFrame(templateFrame);
			}
			if (!frame) {
				result.warnings.push('The custom image field "' + key + '" is not present in the captured template.');
				continue;
			}

			var label = frame.csvFieldLabel || frame.name || key;
			var resolved = await resolveMappedImageField(mappings[key], label);
			if (activeImageFieldObjectUrls[key]) {
				URL.revokeObjectURL(activeImageFieldObjectUrls[key]);
				delete activeImageFieldObjectUrls[key];
			}
			if (resolved.objectUrl) {
				activeImageFieldObjectUrls[key] = resolved.source;
			}

			frame.src = resolved.source;
			frame.noThumb = true;
			if (!frame.image) {
				frame.image = new Image();
				frame.image.crossOrigin = 'anonymous';
			}
			frame.image.src = typeof fixUri === 'function' ? fixUri(resolved.source) : resolved.source;
			await waitForImage(frame.image, label);

			var frameIndex = card.frames.indexOf(frame);
			var frameElement = document.querySelector('#frame-list')?.children[frameIndex];
			var thumbnail = frameElement?.querySelector('img');
			if (thumbnail) {
				thumbnail.src = frame.image.src;
			}
			applied.push(label);
		}
		if (applied.length && typeof drawFrames === 'function') {
			await drawFrames();
		}
		return applied;
	}

	function parseFeatureBoolean(value) {
		var normalized = String(value || '').trim().toLowerCase();
		if (['true', 'yes', 'y', '1', 'x', 'on'].includes(normalized)) {
			return true;
		}
		if (['false', 'no', 'n', '0', 'off'].includes(normalized)) {
			return false;
		}
		return null;
	}

	function controlValueFromCard(definition) {
		var value = card[definition.property];
		if (value === undefined || value === null) {
			return '';
		}
		if (definition.unit === 'x') {
			return Number(value) * card.width;
		}
		if (definition.unit === 'y') {
			return Number(value) * card.height;
		}
		if (definition.unit === 'percent') {
			return Number(value) * 100;
		}
		return value;
	}

	function restoreRegisteredFeatureDefaults(result) {
		if (!window.CSVFeatureRegistry) {
			return;
		}
		CSVFeatureRegistry.definitions.forEach(function (definition) {
			if (definition.id.indexOf('art') === 0) {
				return;
			}
			if (definition.property && hasOwn(result.card, definition.property)) {
				card[definition.property] = JSON.parse(JSON.stringify(result.card[definition.property]));
				setInputValue(definition.input, controlValueFromCard(definition));
			}
		});
		var grayscale = document.querySelector('#grayscale-art');
		if (grayscale) {
			grayscale.checked = !!(result.card.csvFeatureDefaults && result.card.csvFeatureDefaults.artGrayscale);
		}
	}

	function applyTextboxProperty(target, rawValue, result) {
		if (String(rawValue || '').trim() === '') {
			return false;
		}
		var remainder = target.substring('textboxprop:'.length);
		var divider = remainder.lastIndexOf(':');
		var textboxKey = remainder.substring(0, divider);
		var property = remainder.substring(divider + 1);
		if (!textboxKey || !card.text || !card.text[textboxKey]) {
			result.warnings.push('Mapped textbox control "' + target + '" is unavailable in this layout.');
			return false;
		}
		var number = Number(rawValue);
		if (!Number.isFinite(number)) {
			result.warnings.push('Textbox control "' + target + '" requires a number; received "' + rawValue + '".');
			return false;
		}
		if (property === 'x' || property === 'width') {
			card.text[textboxKey][property] = number / card.width;
		} else if (property === 'y' || property === 'height') {
			card.text[textboxKey][property] = number / card.height;
		} else if (property === 'fontSize') {
			card.text[textboxKey].fontSize = number;
		} else {
			result.warnings.push('Textbox property "' + property + '" is not supported.');
			return false;
		}
		return true;
	}

	function applyRegisteredFeature(target, rawValue, result) {
		if (String(rawValue || '').trim() === '' || !window.CSVFeatureRegistry) {
			return false;
		}
		var definition = CSVFeatureRegistry.get(target.substring('feature:'.length));
		if (!definition) {
			result.warnings.push('Mapped feature "' + target + '" is not registered.');
			return false;
		}
		var input = document.querySelector(definition.input);
		if (definition.unit === 'boolean') {
			var booleanValue = parseFeatureBoolean(rawValue);
			if (booleanValue === null) {
				result.warnings.push(definition.label + ' requires a boolean value; received "' + rawValue + '".');
				return false;
			}
			if (input) {
				input.checked = booleanValue;
			}
			if (definition.property) {
				card[definition.property] = booleanValue;
			}
			return true;
		}

		var number = Number(rawValue);
		if (!Number.isFinite(number)) {
			result.warnings.push(definition.label + ' requires a number; received "' + rawValue + '".');
			return false;
		}
		var storedValue = number;
		if (definition.unit === 'x') {
			storedValue = number / card.width;
		} else if (definition.unit === 'y') {
			storedValue = number / card.height;
		} else if (definition.unit === 'percent') {
			storedValue = number / 100;
		}
		if (definition.property) {
			card[definition.property] = storedValue;
		}
		if (input) {
			input.value = number;
		}
		return true;
	}

	function applyMappedFeatures(result) {
		var applied = [];
		var watermarkChanged = false;
		Object.keys(result.features || {}).forEach(function (target) {
			var didApply = false;
			if (target.indexOf('textboxprop:') === 0) {
				didApply = applyTextboxProperty(target, result.features[target], result);
			} else if (target.indexOf('feature:') === 0) {
				didApply = applyRegisteredFeature(target, result.features[target], result);
				watermarkChanged = watermarkChanged || (didApply && target.indexOf('feature:watermark') === 0);
			}
			if (didApply) {
				applied.push(target);
			}
		});
		if (watermarkChanged && typeof watermarkEdited === 'function') {
			watermarkEdited();
		}
		result.appliedFeatures = applied;
	}

	function normalizeCSVSetSymbolRarity(value) {
		var rarity = String(value || '').trim().toLowerCase();
		if (rarity.indexOf('mythic') === 0 || rarity === 'm') { return 'm'; }
		if (rarity.indexOf('rare') === 0 || rarity === 'r') { return 'r'; }
		if (rarity.indexOf('uncommon') === 0 || rarity === 'u') { return 'u'; }
		return 'c';
	}

	function csvSetSymbolFamilies() {
		return window.FrameProjectStore?.getSetSymbolFamilies?.() || [];
	}

	function initialCSVSetSymbolCode() {
		var families = csvSetSymbolFamilies();
		var active = String(card?.setSymbolFamily || '').trim().toLowerCase();
		var collector = String(document.querySelector('#info-set')?.value || '').trim().toLowerCase();
		var legacyCode = String(document.querySelector('#set-symbol-code')?.value || '').trim().toLowerCase();
		for (var candidate of [active, collector, legacyCode]) {
			if (families.some(function (family) { return family.family === candidate; })) return candidate.toUpperCase();
		}
		// Do not require a symbol to have been applied to the live card first.
		if (families.length === 1) return families[0].family.toUpperCase();
		if (families.length > 1) return '';
		return (active || legacyCode || (collector === 'mtg' ? '' : collector)).toUpperCase();
	}

	function refreshCSVSetSymbolFamilies(autoSelect) {
		var input = document.querySelector('#csv-set-symbol-code');
		var select = document.querySelector('#csv-set-symbol-family-select');
		var status = document.querySelector('#csv-set-symbol-status');
		if (!input || !select || !status) return;
		var families = csvSetSymbolFamilies();
		if (autoSelect && !input.value.trim()) input.value = initialCSVSetSymbolCode();
		var code = input.value.trim().toLowerCase();
		select.innerHTML = '';
		var empty = document.createElement('option');
		empty.value = ''; empty.textContent = 'Choose saved family'; select.appendChild(empty);
		families.forEach(function (family) {
			var option = document.createElement('option');
			option.value = family.family; option.textContent = family.family.toUpperCase(); select.appendChild(option);
		});
		var match = families.find(function (family) { return family.family === code; });
		select.value = match ? match.family : '';
		if (match) {
			var names = {c:'Common',u:'Uncommon',r:'Rare',m:'Mythic'};
			var missing = Object.keys(names).filter(function (rarity) { return !match.assets[rarity]; });
			status.textContent = missing.length ? code.toUpperCase() + ' — missing: ' + missing.map(function (rarity) { return names[rarity]; }).join(', ') + '.' :
				code.toUpperCase() + ' ready — Common, Uncommon, Rare and Mythic images saved.';
		} else {
			status.textContent = code ? 'No saved custom family for ' + code.toUpperCase() + '. Upload rarity images here, or use a built-in set code.' : 'Choose a saved family, upload all four rarity images, or enter a built-in set code.';
		}
	}

	function selectCSVSetSymbolFamily(value) {
		var input = document.querySelector('#csv-set-symbol-code');
		if (input && value) input.value = String(value).toUpperCase();
		refreshCSVSetSymbolFamilies(false);
	}

	var csvSetSymbolSavePromise = null;
	function csvSetSymbolFiles() {
		var files = {};
		['c','u','r','m'].forEach(function (rarity) { files[rarity] = document.querySelector('#csv-set-symbol-file-' + rarity)?.files?.[0]; });
		return files;
	}

	async function saveCSVSetSymbolFamily() {
		if (csvSetSymbolSavePromise) return csvSetSymbolSavePromise;
		var button = document.querySelector('#csv-set-symbol-save');
		var input = document.querySelector('#csv-set-symbol-code');
		var status = document.querySelector('#csv-set-symbol-status');
		if (!input || !status) return;
		if (!window.FrameProjectStore?.saveCustomSetSymbolFamily) { status.textContent = 'The set-symbol library is unavailable.'; return; }
		if (button) button.disabled = true;
		try {
			csvSetSymbolSavePromise = FrameProjectStore.saveCustomSetSymbolFamily(input.value, csvSetSymbolFiles(), {statusSelector:'#csv-set-symbol-status',filePrefix:'#csv-set-symbol-file-'});
			var family = await csvSetSymbolSavePromise;
			if (family) selectCSVSetSymbolFamily(family);
			return family;
		} finally {
			csvSetSymbolSavePromise = null;
			if (button) button.disabled = false;
		}
	}

	async function prepareCSVSetSymbolSetup() {
		if (csvSetSymbolSavePromise) await csvSetSymbolSavePromise;
		if (Object.values(csvSetSymbolFiles()).some(Boolean)) throw new Error('Click Save and Use Family to finish loading the selected rarity images before previewing or batching.');
		await window.FrameProjectStore?.ready?.();
		refreshCSVSetSymbolFamilies(true);
	}

	function csvDefaultSetSymbolCode() {
		var input = document.querySelector('#csv-set-symbol-code');
		return String(input?.value || '').trim() || initialCSVSetSymbolCode();
	}

	function loadedCSVSetSymbol() {
		if (card.csvTransformBack) return false;
		var source = String(card.setSymbolSource || '');
		if (!(card.setSymbolBounds && !card.setSymbolBounds.hidden &&
			source && !/\/blank\.png(?:[?#]|$)/i.test(source) &&
			typeof setSymbol !== 'undefined' && setSymbol.complete && setSymbol.naturalWidth > 0 &&
			setSymbol.naturalHeight > 0)) return false;
		// Check the same destination geometry used by drawSetSymbol, not just image loading.
		var zoom = Number(card.setSymbolZoom);
		var width = Number(setSymbol.width) * zoom, height = Number(setSymbol.height) * zoom;
		var x = scaleX(Number(card.setSymbolX)), y = scaleY(Number(card.setSymbolY));
		if (![width,height,x,y].every(Number.isFinite) || width < 1 || height < 1) return false;
		var angle = (Number(card.setSymbolRotate) || 0) * Math.PI / 180;
		var halfWidth = (Math.abs(Math.cos(angle)) * width + Math.abs(Math.sin(angle)) * height) / 2;
		var halfHeight = (Math.abs(Math.sin(angle)) * width + Math.abs(Math.cos(angle)) * height) / 2;
		var cx = x + width / 2, cy = y + height / 2;
		return cx + halfWidth > 0 && cy + halfHeight > 0 &&
			cx - halfWidth < cardCanvas.width && cy - halfHeight < cardCanvas.height;
	}

	function validateFinalCSVSetSymbol(result) {
		if (result.transformFace === 'back') return;
		if (!result.resolvedSetSymbolCode || result.setSymbolProblem || card.setSymbolBounds?.hidden) return;
		if (loadedCSVSetSymbol()) return;
		result.setSymbolProblem = 'Set symbol ' + result.resolvedSetSymbolCode.toUpperCase() +
			' is not visible after CSV placement controls. Check Set Symbol X, Y, and Scale.';
		result.warnings.push(result.setSymbolProblem);
		result.appliedSetSymbol = 'Unavailable';
	}

	async function applyMappedSetSymbol(result) {
		card.csvTransformBack = result.transformFace === 'back';
		var codeInput = document.querySelector('#set-symbol-code');
		var rarityInput = document.querySelector('#set-symbol-rarity');
		var mappedCode = String(result.fields.setCode || '').trim();
		var setCode = mappedCode || String(result.defaultSetSymbolCode || '').trim() || String(card.setSymbolFamily || '').trim();
		result.resolvedSetSymbolCode = setCode;
		// Use the same effective code for the collector line and the rarity symbol.
		// Resolve this before checking hidden symbol bounds so alternate faces still get their set code.
		if (setCode) {
			card.infoSet = setCode.toUpperCase();
			result.card.infoSet = card.infoSet;
			setInputValue('#info-set', card.infoSet);
		}
		if (result.transformFace === 'back') {
			result.appliedSetSymbol = 'Not applicable — transform back';
			return;
		}
		var rarity = normalizeCSVSetSymbolRarity(result.fields.rarity || card.infoRarity || (rarityInput && rarityInput.value));
		if (card.setSymbolBounds?.hidden) {
			result.appliedSetSymbol = 'Removed in template';
			if (setCode) result.warnings.push('Set symbol is intentionally hidden by the selected template.');
			return;
		}
		if (!setCode) {
			result.appliedSetSymbol = loadedCSVSetSymbol() ? 'Captured template symbol' : 'Not configured';
			if (!loadedCSVSetSymbol()) result.warnings.push('No visible set symbol is configured. Enter a default set-symbol code in CSV Import or map the Set Code column.');
			return;
		}
		if (codeInput) codeInput.value = setCode;
		if (rarityInput) rarityInput.value = rarity;
		var label = setCode.toUpperCase() + '-' + rarity.toUpperCase();
		try {
			if (!card.setSymbolBounds) throw new Error('The layout has no set-symbol bounds.');
			var custom = window.FrameProjectStore && typeof FrameProjectStore.getCustomSetSymbolSource === 'function'
				? await FrameProjectStore.getCustomSetSymbolSource(setCode, rarity) : null;
			if (custom) {
				await FrameProjectStore.applyCustomSetSymbolFamily(setCode, rarity);
			} else {
				if (typeof fetchSetSymbol !== 'function' || !(await fetchSetSymbol())) {
					throw new Error('The symbol image was not found. Check the saved family and rarity.');
				}
			}
			// Refit against the final frame layout, even when the same image was
			// cached or reused for consecutive cards.
			if (typeof resetSetSymbol === 'function') resetSetSymbol();
			if (!loadedCSVSetSymbol()) throw new Error('The symbol has no visible image or valid placement.');
			result.appliedSetSymbol = label + (custom ? ' (custom)' : '');
		} catch (error) {
			result.setSymbolProblem = 'Set symbol ' + label + ' could not be loaded or displayed: ' + (error.message || 'unknown error');
			result.warnings.push(result.setSymbolProblem);
			result.appliedSetSymbol = 'Unavailable';
		}
	}

	async function applyMappedOrientation(result) {
		if (typeof setCardOrientation !== 'function') {
			return '';
		}
		var requested = String((result.fields || {}).orientation || '').trim().toLowerCase();
		var aliases = {
			portrait:'portrait',
			vertical:'portrait',
			standard:'portrait',
			landscape:'landscape',
			horizontal:'landscape',
			battle:'landscape'
		};
		var templateOrientation = result.card && Number(result.card.width) > Number(result.card.height)
			? 'landscape'
			: 'portrait';
		var target = templateOrientation;
		if (requested) {
			if (!aliases[requested]) {
				result.warnings.push('Card Orientation "' + requested +
					'" is not recognized. Use Portrait or Landscape; the template orientation was retained.');
			} else {
				target = aliases[requested];
			}
		}
		await setCardOrientation(target, {recordUndo:false});
		card.orientation = target;
		card.landscape = target === 'landscape';
		card.csvImport = card.csvImport || {};
		card.csvImport.orientation = target;
		result.appliedOrientation = target;
		return target;
	}

	function csvDefaultArtistCredit() {
		return String(document.querySelector('#csv-default-artist')?.value || '').trim();
	}

	function applyCSVArtistCredit(result) {
		var artist = String(result.fields.artist || '').trim() || String(result.defaultArtistCredit || '').trim();
		if (artist) {
			// This is a per-face render copy. The CSV data and saved templates
			// are not modified; mapped artist values take precedence.
			result.fields.artist = artist;
			result.card.infoArtist = artist;
		}
	}

	// Build the same textured base and masked colors that the Color Identity Pips
	// pack uses. Full-canvas SVG layers are placed relative to the original type
	// field, with the stock Transform layout's recommended 88 px text inset.
	function csvColorPipFrames(colors, field, width, height) {
		var directory = '/img/frames/m15/ciPips/';
		// Maintain the original 1500:2100 artwork aspect ratio on any card.
		var horizontalScale = height * (1500/2100) / width;
		var centerX = Number(field.x) + (0.1 - 0.0854)*horizontalScale;
		var centerY = Number(field.y) + Number(field.height)/2 + (1242/2100 - (0.5664+0.0543/2));
		var artBounds = {x:centerX-0.1*horizontalScale,y:centerY-1242/2100,width:horizontalScale,height:1};
		var baseBounds = {x:artBounds.x+0.0767*horizontalScale,y:artBounds.y+0.5748,width:0.0467*horizontalScale,height:0.0334};
		var base = {name:'Color Identity Pip Base',src:directory+'base.png',bounds:baseBounds,masks:[],csvColorPip:true};
		// Rotated thirds in clockwise order: lower left, top, lower right.
		var masks = colors.length === 2 ? ['firstHalf','secondHalf'] : colors.length === 3 ?
			['firstThirdRotated','secondThirdRotated','thirdThirdRotated'] : colors.length > 3 ?
			colors.map(function (_,i) {return 'sector'+colors.length+'-'+(i+1);}) : [];
		var labels={W:'White',U:'Blue',B:'Black',R:'Red',G:'Green'};
		return {shift:(88/2010)*horizontalScale,frames:[base].concat(colors.map(function (color,i) {
			return {name:labels[color]+' Pip',src:directory+color.toLowerCase()+'.svg',bounds:Object.assign({},artBounds),
				ogBounds:{x:0,y:0,width:1,height:1},maskCanvasBounds:{x:0,y:0,width:1,height:1},
				masks:masks.length ? [{name:masks[i].replace('Rotated','').replace(/([a-z])([A-Z])/g,'$1 $2'),src:directory+masks[i]+'.svg',noThumb:true}] : [],csvColorPip:true};
		}))};
	}
	async function applyCSVBackColorIndicator(result) {
		card.csvTransformBack = result.transformFace === 'back';
		delete card.csvBackColorIndicator;
		if (result.transformFace !== 'back') return;
		if (tokenFace(result)) {
			result.colorIndicatorStatus = 'Not applicable — token back uses its own frame.';
			return;
		}
		// Replace any existing stock pip layers on this render copy, not on the saved project.
		for (var i=card.frames.length-1;i>=0;i--) {
			if (card.frames[i].csvColorPip || /\/img\/frames\/m15\/ciPips\//i.test(card.frames[i].src || '')) {
				document.querySelector('#frame-list')?.children[i]?.remove();
				card.frames.splice(i,1);
			}
		}
		if (String(result.fields.manaCost || '').trim()) {
			result.colorIndicatorStatus = 'Not needed — back face has a mana cost';
			return;
		}
		// Preserve the order explicitly specified in the alternate color identity.
		var colors = parseFrameColors(result.fields.color, result.fields.colorIdentity, '');
		if (!colors.length) {
			result.colorIndicatorStatus = 'Not needed — colorless back face';
			return;
		}
		var typeEntry = Object.entries(card.text || {}).find(function (entry) {
			var field = entry[1];
			return !field.hidden && (entry[0] === 'type' ||
				(typeof cardTextSemanticRole === 'function' && cardTextSemanticRole(field, entry[0]) === 'type'));
		});
		var field = typeEntry && typeEntry[1];
		if (!field || ![field.x,field.y,field.width,field.height,card.width,card.height].every(function (value) {return Number.isFinite(Number(value));}) ||
			Number(field.height) <= 0 || Number(card.width) <= 0 || Number(card.height) <= 0 || Number(field.rotation || 0) !== 0) {
			result.colorIndicatorProblem = 'Colored transform back has no usable horizontal type-line field for its color indicator.';
			return;
		}
		var pip = csvColorPipFrames(colors,field,card.width,card.height);
		if (Number(field.width) <= pip.shift) {
			result.colorIndicatorProblem = 'Type-line field is too narrow to reserve the color indicator.';
			return;
		}
		try {
			await waitForFrameImages(async function () {
				for (var layer of pip.frames) {
					card.frames.unshift(layer);
					await addFrame([],layer);
				}
			});
			for (var layer of pip.frames) {
				await waitForImage(layer.image,layer.name);
				for (var mask of layer.masks) await waitForImage(mask.image,layer.name+' / '+mask.name);
			}
		} catch(error) {
			result.colorIndicatorProblem = 'Color Identity Pips could not be loaded: '+(error.message || error);
			return;
		}
		field.x = Number(field.x) + pip.shift;
		field.width = Number(field.width) - pip.shift;
		result.colorIndicatorStatus = 'Applied — '+colors.join('')+' (Color Identity Pips with bevel base)';
	}

	async function applyPreviewToCurrentCard(result, audit) {
		if (result.defaultSetSymbolCode === undefined) result.defaultSetSymbolCode = csvDefaultSetSymbolCode();
		if (result.defaultArtistCredit === undefined) result.defaultArtistCredit = csvDefaultArtistCredit();
		applyCSVArtistCredit(result);
		await applyNamedProjectTemplate(result);
		await applyBuiltInFrameTemplate(result);
		if(!result.appliedTemplateName){
			window.TemplateThemes?.mapFields(result.card,result.templateFields,result.warnings);
			if(window.TemplateThemes)await TemplateThemes.apply(result.card,result.fields,result.warnings);
		}
		if ((result.appliedTemplateName || result.appliedBuiltInLayout || result.card.csvImport?.templateColors) && typeof loadCardData === 'function') {
			// A cached built-in layout includes canvas dimensions, version, art,
			// symbols and layout defaults too. Restoring only its text leaves the
			// previous preview's frame settings active.
			var layoutName = result.appliedTemplateName || result.appliedBuiltInLayout || 'Captured template';
			var restored = await loadCardData(result.card, layoutName);
			if (restored === false) {
				throw new Error('The frame layout "' + layoutName + '" could not be restored.');
			}
			result.loadedNamedTemplate = !!result.appliedTemplateName;
			activeTransformLayout = false;
		} else {
			restoreTemplateTextLayout(result);
			var previewText = JSON.parse(JSON.stringify(result.card.text || {}));
			var previewValues = {};
			Object.keys(previewText).forEach(function (key) {
				previewValues[key] = previewText[key].text || '';
			});
			replaceLiveTextObjects(previewText, previewValues, false);
			if (typeof loadTextOptions === 'function' && Object.keys(card.text || {}).length) {
				loadTextOptions(card.text);
			}
		}
		card.csvImport = JSON.parse(JSON.stringify(result.card.csvImport));
		card.csvTransformBack = result.transformFace === 'back';
		delete card.csvBackColorIndicator;
		await applyMappedOrientation(result);

		['infoNumber', 'infoRarity', 'infoSet', 'infoLanguage', 'infoYear', 'infoArtist'].forEach(function (key) {
			if (hasOwn(result.card, key)) {
				card[key] = result.card[key];
			}
		});

		setInputValue('#info-number', card.infoNumber);
		setInputValue('#info-rarity', card.infoRarity);
		setInputValue('#info-set', card.infoSet);
		setInputValue('#info-language', card.infoLanguage);
		setInputValue('#info-year', card.infoYear);
		setInputValue('#info-artist', card.infoArtist);
		setInputValue('#art-artist', card.infoArtist);

		var selectedKey = Object.keys(card.text)[selectedTextIndex] || Object.keys(card.text)[0];
		if (selectedKey) {
			setInputValue('#text-editor', card.text[selectedKey].text || '');
			setInputValue('#text-editor-font-size', card.text[selectedKey].fontSize || 0);
		}

		if (result.transformFace && !result.appliedTemplateName && !tokenFace(result)) {
			applyTransformLayout(result);
		}
		try {
			await applyMappedArt(result);
		} catch (error) {
			if (!audit) throw error;
			audit.artError = error.message || String(error);
			// Never assess the previous card's art after a failed load.
			uploadArt('/img/blank.png', '');
			await waitForImage(art, 'Blank art placeholder');
		}
		await waitForCardFonts();
		result.appliedFrameType = await applyMappedFrame(result);
		try {
			result.appliedImageFields = await applyMappedImageFields(result);
		} catch (error) {
			if (!audit) throw error;
			audit.imageError = error.message || String(error);
		}
		// Restore captured feature controls before loading/fitting the rarity symbol.
		// Explicit CSV feature mappings still run last and may override that placement.
		restoreRegisteredFeatureDefaults(result);
		await applyMappedSetSymbol(result);
		applyMappedFeatures(result);
		await applyCSVBackColorIndicator(result);
		validateFinalCSVSetSymbol(result);

		if (typeof bottomInfoEdited === 'function') {
			await bottomInfoEdited();
		}
		if (typeof drawText === 'function') {
			await drawText();
		} else if (typeof drawTextBuffer === 'function') {
			drawTextBuffer();
		} else if (typeof drawCard === 'function') {
			drawCard();
		}
		if (Array.isArray(window.CardTextCollisionWarnings)) {
			window.CardTextCollisionWarnings.forEach(function (warning) {
				if (!result.warnings.includes(warning)) {
					result.warnings.push(warning);
				}
			});
		}
	}


	function shouldIncludeRow(fields) {
		if (!hasOwn(fields, 'include') || String(fields.include || '').trim() === '') {
			return true;
		}
		var value = String(fields.include).trim().toLowerCase();
		return !['false', 'no', 'n', '0', 'off', 'exclude', 'skip'].includes(value);
	}

	function sanitizeBaseName(value, fallback) {
		var safe = String(value || '').trim()
			.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
			.replace(/[. ]+$/g, '')
			.replace(/\s+/g, ' ');
		if (!safe) {
			safe = fallback;
		}
		if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(safe)) {
			safe = '_' + safe;
		}
		return safe.substring(0, 120);
	}

	function uniqueFileName(baseName, extension, usedNames) {
		var candidate = baseName + extension;
		var number = 2;
		while (usedNames[candidate.toLowerCase()]) {
			candidate = baseName + ' (' + number + ')' + extension;
			number++;
		}
		usedNames[candidate.toLowerCase()] = true;
		return candidate;
	}

	function canvasToBlob(canvas) {
		return new Promise(function (resolve, reject) {
			canvas.toBlob(function (blob) {
				if (blob) {
					resolve(blob);
				} else {
					reject(new Error('The rendered card could not be converted to PNG.'));
				}
			}, 'image/png');
		});
	}

	function downloadBlob(blob, fileName) {
		var link = document.createElement('a');
		var url = URL.createObjectURL(blob);
		link.href = url;
		link.download = fileName;
		document.body.appendChild(link);
		link.click();
		link.remove();
		setTimeout(function () {
			URL.revokeObjectURL(url);
		}, 30000);
	}

	async function writeBlobToDirectory(directoryHandle, fileName, blob) {
		var fileHandle = await directoryHandle.getFileHandle(fileName, {create: true});
		var writable = await fileHandle.createWritable();
		await writable.write(blob);
		await writable.close();
	}

	var DEFAULT_BATCH_MINIMUM_PT = 7;
	const HARD_MINIMUM_PT = 6.5;
	function productionLimit(value) {
		return Number.isFinite(value) && value > 0 ? Math.max(HARD_MINIMUM_PT,value) : DEFAULT_BATCH_MINIMUM_PT;
	}
	var csvPreviewInProgress = false;
	function activeCSVMinimumPt() {
		var value = Number(window.CardTextProductionMinimumPt);
		return productionLimit(value);
	}
	function fitBelowPrintMinimum(fit, minimumPt) {
		var pt = conformancePrintPoints(fit.minimumRenderedPixels);
		return Number.isFinite(pt) && pt < minimumPt;
	}

	function removeOverLimitFlavor(textFields, fits, minimumPt, takePointLayout) {
		var removed = [];
		var seen = new Set();
		var pairKeys = takePointLayout?.prototypeKey && takePointLayout?.rulesKey ? [takePointLayout.prototypeKey,takePointLayout.rulesKey] : [];
		var sharedFitFailed = (fits || []).some(function(fit) {return fit && pairKeys.includes(fit.key) && (fit.failed || fitBelowPrintMinimum(fit,minimumPt));});
		(fits || []).forEach(function (fit) {
			if (!fit || (!fit.failed && !fitBelowPrintMinimum(fit, minimumPt) && !(sharedFitFailed && pairKeys.includes(fit.key))) || seen.has(fit.key)) return;
			if (!conformanceBodyField(fit.key,textFields?.[fit.key])) return;
			var field = textFields && textFields[fit.key];
			if (!field || field.hidden) return;
			var original = String(field.text || '');
			// The CSV builder stores flavor after a renderer-recognized delimiter.
			// Match the first delimiter so the italic text and its divider disappear.
			var marker = /\{(?:old)?flavor\}|\/\/\//i.exec(original);
			if (!marker) return;
			var rules = original.slice(0, marker.index).trimEnd();
			var flavor = original.slice(marker.index + marker[0].length).trim();
			// Keep standalone flavor-only cards intact. A Take Point card with
			// rules in its separate prototype field can still omit main-box flavor.
			var hasTakePointRules = fit.key === takePointLayout?.rulesKey && !!String(textFields?.[takePointLayout?.prototypeKey]?.text || '').trim();
			if ((!rules.trim() && !hasTakePointRules) || !flavor) return;
			field.text = rules;
			seen.add(fit.key);
			removed.push({field:fit.label || fit.key, key:fit.key, reduction:fit.reduction, printPt:conformancePrintPoints(fit.minimumRenderedPixels)});
		});
		return removed;
	}

	// Evaluate the actual post-layout fit of both responsive Take Point fields.
	// The source CSV and template are never changed. The original batch
	// threshold determines fallbacks even on a lower-point-size retry.
	function takePointShortFallback(cardData, fields, fits, minimumPt) {
		var layout = takePointTextFields(cardData,fields);
		if (!layout || !layout.prototypeKey || !layout.rulesKey) return null;
		var bodyFits = (fits || []).filter(function (fit) {
			return fit && [layout.prototypeKey,layout.rulesKey].includes(fit.key);
		});
		var triggered = bodyFits.filter(function (fit) {return fit.failed || fitBelowPrintMinimum(fit, minimumPt);});
		if (!triggered.length) return {version:'full',changed:false};
		var shortText = normalizeCardTextWhitespace(fields.ability3 || '');
		var prototype = cardData.text[layout.prototypeKey];
		if (!shortText.trim() || shortText === normalizeCardTextWhitespace(prototype.text || '')) {
			return {version:'full',changed:false,missingShort:true};
		}
		prototype.text = shortText;
		return {version:'short',changed:true,triggered:triggered.map(function (fit) {
			return {key:fit.key,label:fit.label||fit.key,reduction:fit.reduction,printPt:conformancePrintPoints(fit.minimumRenderedPixels),failed:!!fit.failed};
		}),keys:[layout.prototypeKey,layout.rulesKey]};
	}
	async function redrawBatchText() {
		await drawText();
		var selectedKey = Object.keys(card.text)[selectedTextIndex] || Object.keys(card.text)[0];
		if (selectedKey) setInputValue('#text-editor', card.text[selectedKey].text || '');
		await new Promise(function (resolve) {
			requestAnimationFrame(function () {requestAnimationFrame(resolve);});
		});
	}

	// The one fitting policy for interactive previews, conformance and exports.
	// Always try the original mapped text, then apply one fallback at a time
	// and measure again before deciding whether the other one is necessary.
	async function fitMappedCardText(renderResult, minimumPt) {
		var takePoint = null, removedFlavor = [], actions = [];
		var layout = takePointTextFields(card,renderResult.fields);
		var rarity = normalizeCSVSetSymbolRarity(renderResult.fields.rarity || card.infoRarity);
		// Build independent alternatives from the original mapped face. Never
		// carry a rejected trial's text or warnings into the next candidate.
		var originalFits=window.CardTextFitResults||[];
		var trialFields=Object.fromEntries(Object.entries(card.text).map(([key,field])=>[key,{...field}]));
		var shortOption=takePointShortFallback({...card,text:trialFields},renderResult.fields,originalFits,minimumPt);
		var flavorOption=removeOverLimitFlavor(trialFields,originalFits,minimumPt,layout);
		var flavorFirst=rarity==='c'||rarity==='u';
		var order=flavorFirst?['flavor','takePoint']:['takePoint','flavor'];
		var available=order.filter(action=>action==='flavor'?flavorOption.length:shortOption?.changed);
		var candidates=available.length===2?[[available[0]],[available[1]],available]:available.length?[available]:[];
		var keys=new Set(flavorOption.map(item=>item.key));
		if(shortOption?.changed)keys.add(layout.prototypeKey);
		var originals=new Map([...keys].map(key=>[key,card.text[key].text]));
		takePoint=shortOption;
		for(var candidate of candidates){
			for(var [key,value] of originals)card.text[key].text=value;
			actions=candidate;
			removedFlavor=actions.includes('flavor')?flavorOption:[];
			for(var removal of removedFlavor)card.text[removal.key].text=trialFields[removal.key].text;
			if(actions.includes('takePoint')){
				card.text[layout.prototypeKey].text=trialFields[layout.prototypeKey].text;
				takePoint=shortOption;
			}else if(shortOption)takePoint={version:'full',changed:false};
			await redrawBatchText();
			var failed=(window.CardTextFitResults||[]).some(fit=>fit&&
				(keys.has(fit.key)||fit.key===layout?.rulesKey||fit.key===layout?.prototypeKey)&&
				(fit.failed||fitBelowPrintMinimum(fit,minimumPt)));
			if(!failed)break;
			if(shortOption?.missingShort)takePoint=shortOption;
		}
		var finalFits=window.CardTextFitResults || [];
		function sizeDescription(fit){
			var pt=conformancePrintPoints(fit.minimumRenderedPixels);
			return (fit.label||fit.key)+' −'+fit.reduction+' px'+(Number.isFinite(pt)?' ('+pt.toFixed(3)+' pt)':'')+(fit.failed?' (overflow)':'');
		}
		// Record the real order of adjustments and the final fit after both.
		actions.forEach(function(action){
			if(action==='takePoint'){
				renderResult.warnings.push('Take Point: Ability 3 (short reminder) replaced Ability after '+
					takePoint.triggered.map(function(fit){return fit.label+' needed −'+fit.reduction+' px'+(Number.isFinite(fit.printPt)?' ('+fit.printPt.toFixed(3)+' pt)':'')+(fit.failed?' (overflow)':'');}).join('; ')+
					'. Final fit: '+finalFits.filter(function(fit){return takePoint.keys.includes(fit.key);}).map(sizeDescription).join('; ')+'.');
			}else{
				removedFlavor.forEach(function(removal){
					var fitted=finalFits.find(function(fit){return fit.key===removal.key;});
					renderResult.warnings.push(removal.field+': flavor text removed automatically (original reduction −'+removal.reduction+' px'+(Number.isFinite(removal.printPt)?' ('+removal.printPt.toFixed(3)+' pt)':'')+'; threshold '+minimumPt+' pt or unresolved overflow'+(fitted?'; final '+sizeDescription(fitted):'; no body words remain')+').');
				});
			}
		});
		if(takePoint?.missingShort)renderResult.warnings.push('Take Point: full reminder exceeded fit limit, but Ability 3 was blank or identical; full reminder retained.');
		return {removedFlavor:removedFlavor,takePointVersion:takePoint?.version||null,actions:actions,minimumPt:minimumPt};
	}

	async function prepareBatchCard(job, face, audit, minimumPt = activeCSVMinimumPt(), isPreview = false) {
		var renderResult = renderResultForFace(job.result, face);
		renderResult.defaultSetSymbolCode = job.defaultSetSymbolCode;
		renderResult.defaultArtistCredit = job.defaultArtistCredit;
		if (audit) audit.renderResult = renderResult;
		await applyPreviewToCurrentCard(renderResult, audit);
		// A saved template can restore its own text after CSV mapping. Check the
		// live room before the shared preview/export fit and its removal policy.
		if(card.csvEmbarkLayout && card.dungeonModules?.length){
			const last=card.dungeonModules[card.dungeonModules.length-1];
			const field=card.text?.[last.textKey];
			const flavor=String(renderResult.fields.flavorText||'').replace(/\{(?:lns|line|linenospace)\}/gi,' ').replace(/\s+/g,' ').trim();
			if(field && flavor && field.text && !field.text.includes('{flavor}')){
				field.text+='{flavor}'+flavor;
				field.csvSingleLineFlavor=true;
				await redrawBatchText();
			}
		}
		if ((renderResult.setSymbolProblem || renderResult.colorIndicatorProblem) && !audit && !isPreview) throw new Error(renderResult.setSymbolProblem || renderResult.colorIndicatorProblem);
		if (audit) audit.layoutReady = true;
		// Named template loads do not always use the frame image tracker.
		// Check their actual frame and mask images before declaring conformance.
		for (var frame of card.frames || []) {
			if (frame.image && frame.src && !frame.stretch) await waitForImage(frame.image, 'Frame "' + (frame.name || frame.src) + '"');
			for (var mask of frame.masks || []) {
				if (mask.image && mask.src) await waitForImage(mask.image, 'Mask "' + (mask.name || mask.src) + '"');
			}
		}
		var originalFitWarnings = (window.CardTextCollisionWarnings || []).slice();
		await new Promise(function (resolve) {
			requestAnimationFrame(function () {requestAnimationFrame(resolve);});
		});
		if (audit) audit.beforeFits = snapshotConformanceFits();
		// Remove stale warnings from the initial render; the final fit replaces them.
		renderResult.warnings = renderResult.warnings.filter(function(warning){return !originalFitWarnings.includes(warning);});
		var fitting = await fitMappedCardText(renderResult,minimumPt);
		if(card.csvEmbarkLayout && window.DungeonModules?.centerEmbarkArt && typeof art!=='undefined'){
			DungeonModules.centerEmbarkArt(card,art);
			setInputValue('#art-x',card.artX*card.width);
			setInputValue('#art-y',card.artY*card.height);
			setInputValue('#art-zoom',card.artZoom*100);
			setInputValue('#art-rotate',0);
		}
		renderResult.textFitting = fitting;
		if (typeof drawCard === 'function') drawCard();
		if (audit) {
			audit.afterFits = snapshotConformanceFits();
			audit.removedFlavor = fitting.removedFlavor;
			audit.takePointVersion = fitting.takePointVersion;
		}
		var warnings=renderResult.warnings.slice();
		if(isPreview){
			// The preview should show the actual remaining fit problems, even
			// when both fallbacks have already been used.
			renderResult.warnings=[...new Set(warnings.concat(window.CardTextCollisionWarnings||[]))];
		}
		return {removedFlavor:fitting.removedFlavor, warnings:warnings, renderResult:renderResult};
	}

	// Estimate nominal printed font size at standard 2.5 × 3.5 inch trim.
	// Use the actual render height, not CSS pixels or the production reduction.
	function conformanceBodyField(key, field) { return cardTextIsBodyField(key,field); }
	function conformancePrintPoints(pixels) { return cardTextPrintPoints(pixels); }
	function conformancePrintSize(fits, checks) {
		if (checks.some(function (check) {return check.area === 'Template / mapped content' && check.state === 'FAIL';}))
			return {status:'unknown',reason:'Template content could not be fully verified.'};
		var byKey = new Map(fits.map(function (fit) {return [fit.key, fit];}));
		var sizes = [], missing = [];
		Object.keys(card.text || {}).forEach(function (key) {
			var field = card.text[key];
			if (!conformanceBodyField(key,field) || !String(field.text || '').trim()) return;
			var fit = byKey.get(key);
			// Basic-land mana icons and formatting-only fields have no printed words.
			var hasWords = String(field.text || '').replace(/{[^{}]*}/g,'').trim() || /{ruby:/i.test(field.text);
			if (!hasWords && (!fit || fit.printPt === null)) return;
			if (!fit || fit.failed || !Number.isFinite(fit.printPt)) missing.push(field.name || key);
			else sizes.push(fit.printPt);
		});
		if (missing.length) return {status:'unknown',reason:'Unmeasured or overflowing body field(s): ' + missing.join(', ')};
		return sizes.length ? {status:'measured',minPt:Math.min.apply(null,sizes)} : {status:'no-body'};
	}

	// Report-only diagnostics use the same mapped layout and two-pass text fitting as export.
	function snapshotConformanceFits() {
		return (window.CardTextFitResults || []).filter(function (fit) {
			return fit && String(card.text?.[fit.key]?.text || '').trim() && !card.text[fit.key].hidden;
		}).map(function (fit) { return Object.assign({}, fit, {obstacles:(fit.obstacles || []).slice(),
			bodyField:conformanceBodyField(fit.key,card.text[fit.key]), printPt:conformancePrintPoints(fit.minimumRenderedPixels)}); });
	}

	function conformanceArtPlacement() {
		var zoom = Number(card.artZoom), w = art.width * zoom, h = art.height * zoom;
		var x = scaleX(Number(card.artX)), y = scaleY(Number(card.artY));
		if (![w,h,x,y].every(Number.isFinite) || w < 1 || h < 1) return false;
		var angle = (Number(card.artRotate) || 0) * Math.PI / 180;
		var hw = (Math.abs(Math.cos(angle)) * w + Math.abs(Math.sin(angle)) * h) / 2;
		var hh = (Math.abs(Math.sin(angle)) * w + Math.abs(Math.cos(angle)) * h) / 2;
		var b = card.artBounds || {x:0,y:0,width:1,height:1};
		var bx = scaleX(b.x), by = scaleY(b.y), bw = scaleWidth(b.width), bh = scaleHeight(b.height);
		return bw > 0 && bh > 0 && x+w/2+hw > bx && x+w/2-hw < bx+bw &&
			y+h/2+hh > by && y+h/2-hh < by+bh;
	}

	async function inspectConformanceFace(entry, limit) {
		var audit = {}, checks = [], fits = [], failures = [], warnings = [];
		var add = function (area, state, detail) { checks.push({area:area,state:state,detail:detail}); };
		var expectedFields = entry.face === 'back' ? entry.job.result.alternateFields : entry.job.result.fields;
		var expectedCode = String(expectedFields?.setCode || entry.job.defaultSetSymbolCode || '').trim().toUpperCase();
		var expectedRarity = String(expectedFields?.rarity || '').trim();
		var expectedArt = String(expectedFields?.artUrl || expectedFields?.artFile || '').trim();
		var template = expectedFields?.template || [expectedFields?.frameType,expectedFields?.frameVariant].filter(Boolean).join(' / ') || 'Captured template';
		try {
			var prepared = await prepareBatchCard(entry.job, entry.face, audit, limit);
			warnings = prepared.warnings;
		} catch (error) {
			add('Layout / render', 'FAIL', error.message || String(error));
		}
		if (!audit.layoutReady) {
			add('Set code', 'NOT CHECKED', 'Expected ' + (expectedCode || '(not configured)') + '; layout was not prepared.');
			add('Set symbol', 'NOT CHECKED', 'Expected ' + (expectedCode || '(not configured)') + ' / ' + (expectedRarity || '(no CSV rarity)') + '; layout was not prepared.');
			add('Art', 'NOT CHECKED', 'Expected ' + (expectedArt || '(not mapped)') + '; layout was not prepared.');
			add('Text fit', 'NOT CHECKED', 'Layout was not prepared.');
		} else {
			var result = audit.renderResult;
			template = result.appliedTemplateName || result.appliedBuiltInLayout || result.appliedFrameType || template;
			var actualCode = String(card.infoSet || '').trim().toUpperCase();
			var footerEnabled = !!document.querySelector('#enableCollectorInfo')?.checked;
			var footerField = Object.values(card.bottomInfo || {}).some(function (field) {
				return !field.hidden && /\{elemidinfo-set\}/i.test(String(field.text || ''));
			});
			var codeOK = !!expectedCode && actualCode === expectedCode && footerEnabled && footerField;
			add('Set code / collector footer', codeOK ? 'PASS' : 'FAIL',
				'Expected ' + (expectedCode || '(not configured)') + '; actual ' + (actualCode || '(blank)') +
				'; collector info ' + (footerEnabled ? 'enabled' : 'disabled') + '; set-code field ' + (footerField ? 'present' : 'missing'));
			var rarity = normalizeCSVSetSymbolRarity(expectedRarity || card.infoRarity);
			var validRarity = /^(c|u|r|m|common|uncommon|rare|mythic(?: rare)?)$/i.test(expectedRarity);
			var symbolLabel = expectedCode + '-' + rarity.toUpperCase();
			var actualSymbol = String(result.appliedSetSymbol || '');
			var symbolOK = !!expectedCode && validRarity && !result.setSymbolProblem &&
				actualSymbol.split(' ')[0] === symbolLabel && loadedCSVSetSymbol();
			if (entry.face === 'back') {
				add('Set symbol / rarity', card.csvTransformBack && !loadedCSVSetSymbol() ? 'PASS' : 'FAIL',
					'Not applicable — rarity set symbol intentionally omitted on transform back.');
				add('Color indicator', result.colorIndicatorProblem || !result.colorIndicatorStatus ? 'FAIL' : 'PASS',
					result.colorIndicatorProblem || result.colorIndicatorStatus || 'Back-face color indicator was not evaluated.');
			} else add('Set symbol / rarity', symbolOK ? 'PASS' : 'FAIL',
				'Expected ' + (expectedCode ? symbolLabel : '(set code missing)') + '; CSV rarity ' + (expectedRarity || '(blank)') +
				'; applied ' + (actualSymbol || '(none)') + '; ' + (card.setSymbolBounds?.hidden ? 'hidden by template' :
				result.setSymbolProblem || (loadedCSVSetSymbol() ? 'image loaded and placed on canvas' : 'no visible image or invalid placement')) +
				(validRarity ? '' : '; missing or unrecognized CSV rarity'));
			var artSource = String(result.appliedArtSource || '');
			var artOK = !!expectedArt && !audit.artError && artSource && !/\/blank\.png(?:[?#]|$)/i.test(artSource) &&
				art.complete && art.naturalWidth > 0 && art.naturalHeight > 0 && conformanceArtPlacement();
			add('Art / art bounds', artOK ? 'PASS' : 'FAIL',
				'Expected ' + (expectedArt || '(no face-specific art mapped)') + '; applied ' + (result.appliedArt || '(none)') +
				'; ' + (audit.artError || (artOK ? art.naturalWidth + ' × ' + art.naturalHeight + ' px; image intersects art bounds' :
				'no verified face-specific image or valid art placement')));
			if (audit.imageError) add('Custom image fields', 'FAIL', audit.imageError);
			if (audit.afterFits) {
				fits = audit.afterFits;
				failures = currentMinimumTextFailures(entry.identity, limit);
				var measuredKeys = new Set(fits.map(function (fit) {return fit.key;}));
				var missing = Object.keys(card.text || {}).filter(function (key) {
					var field = card.text[key];
					return !field.hidden && String(field.text || '').trim() && !measuredKeys.has(key);
				});
				add('Text fit', failures.length || missing.length ? 'FAIL' : 'PASS',
					fits.length + ' nonempty visible field(s) measured; ' + failures.length + ' outside production limit or overflowing' +
					(missing.length ? '; unmeasured fields: ' + missing.join(', ') : ''));
				warnings.filter(function (warning) {
					return /does not contain|multiple custom fields match|mapping target.*not present|custom image field.*not present|frame type.*(?:unavailable|not recognized)|alternate-face text fields are blank/i.test(warning);
				}).forEach(function (warning) {add('Template / mapped content', 'FAIL', warning);});
			} else add('Text fit', 'NOT CHECKED', 'Rendering or asset verification stopped before final text measurement.');
			try { cardCanvas.getContext('2d').getImageData(0,0,1,1); }
			catch (error) { add('Canvas exportability', 'FAIL', error.message || String(error)); }
		}
		return {identity:entry.identity, template:template, checks:checks, fits:fits, beforeFits:audit.beforeFits || [],
			printSize:audit.afterFits ? conformancePrintSize(fits,checks) : {status:'unknown',reason:'Final layout not measured.'},
			removedFlavor:audit.removedFlavor || [], takePointVersion:audit.takePointVersion || null, failures:failures, warnings:warnings,
			passed:checks.every(function (check) {return check.state === 'PASS';}),
			retryable:checks.every(function (check) {return check.state === 'PASS' || check.area === 'Text fit';}) &&
				isRetryableTextFailure(failures) && !checks.some(function (check) {return /unmeasured fields/.test(check.detail);})};
	}

	function conformancePrintSummary(records) {
		var faces = records.map(function (record) {return record.printSize || {status:'unknown'};});
		var groups = new Map();
		records.forEach(function (record,i) {
			var row = record.identity.row;
			if (!groups.has(row)) groups.set(row,[]);
			groups.get(row).push(faces[i]);
		});
		var cards = Array.from(groups.values()).map(function (group) {
			if (group.some(function (face) {return face.status === 'unknown';})) return {status:'unknown'};
			var measured = group.filter(function (face) {return face.status === 'measured';});
			return measured.length ? {status:'measured',minPt:Math.min.apply(null,measured.map(function (face) {return face.minPt;}))} : {status:'no-body'};
		});
		var lines = ['PRINTED RULES / BODY TEXT SIZE', '------------------------------',
			'Nominal point size at 2.5 × 3.5 inch print trim, after final fitting and any flavor removal.',
			'Uses the smallest rendered word size across body fields; includes inline font size changes and retained flavor, excludes titles, type, P/T, mana-only fields and ruby annotations.',
			'Cards with two faces use the smaller measured face. Unknown/overflow is not assumed to pass. A measured face can still fail other production checks.',
			'Thresholds are inclusive, cumulative, and evaluated before rounding.'];
		function addGroup(label, items) {
			var measured = items.filter(function (item) {return item.status === 'measured';});
			var none = items.filter(function (item) {return item.status === 'no-body';}).length;
			var unknown = items.length - measured.length - none;
			function pct(n,d) {return d ? (100*n/d).toFixed(1) + '%' : 'N/A';}
			lines.push('', label + ': ' + items.length + ' total; ' + measured.length + ' measured; ' + none + ' no body text; ' + unknown + ' unknown/overflow');
			[8,7].forEach(function (threshold) {
				var count = measured.filter(function (item) {return item.minPt >= threshold;}).length;
				lines.push('  >= ' + threshold + ' pt: ' + count + ' / ' + items.length + ' (' + pct(count,items.length) + ' of all); ' +
					pct(count,measured.length) + ' of measured');
			});
			var low = measured.filter(function (item) {return item.minPt < 7;}).length;
			lines.push('  < 7 pt: ' + low + ' (' + pct(low,measured.length) + ' of measured)');
		}
		addGroup('Unique cards (CSV rows)',cards);
		addGroup('Card faces',faces);
		return lines;
	}

	function detailedConformanceReport(records, totalCards, limit) {
		var failed = records.filter(function (record) {return !record.passed;});
		var retryable = failed.filter(function (record) {return record.retryable;});
		var smallest = Math.min(...retryable.flatMap(function(record) {return record.failures.map(function(fit){return fit.printPt;});}));
		var lines = ['CardConjurer CSV Conformance Report', 'Generated: ' + new Date().toLocaleString(), '',
			'SUMMARY', '-------', 'Card faces checked or attempted: ' + totalCards,
			'Passed: ' + (totalCards - failed.length), 'Failed: ' + failed.length,
			'CSV rows with failed faces: ' + new Set(failed.map(function (record) {return record.identity.row;})).size,
			'Faces with flavor removed: ' + records.filter(function (record) {return record.removedFlavor.length;}).length,
			'Take Point faces using full reminder: ' + records.filter(function (record) {return record.takePointVersion === 'full';}).length,
			'Take Point faces using short reminder (Ability 3): ' + records.filter(function (record) {return record.takePointVersion === 'short';}).length,
			'Production minimum printed body text: ' + limit + ' pt; flavor removed or Take Point shortened when body text falls below this minimum or overflows',
			'Fallback priority: Common/Uncommon — flavor first; Rare/Mythic — Take Point first. Try each change alone before combining both.',
			'Faces below the hard 6.5 pt floor (excluded from retry): ' + failed.filter(record=>record.failures.some(f=>Number.isFinite(f.printPt)&&f.printPt<HARD_MINIMUM_PT)).length,
			'Font-size-only retry candidates: ' + retryable.length,
			'Smallest required retry point size: ' + (retryable.length ? smallest.toFixed(3) + ' pt' : 'None'),
			'No PNG or ZIP files generated. CSV and saved templates are unchanged.',
			'Asset checks verify loaded images and placement, not the artistic correctness or pixel-level visibility of their content.', '',
			].concat(conformancePrintSummary(records), ['', 'FAILURES BY CHECK', '-----------------']);
		var categories = new Map();
		failed.forEach(function (record) {
			var unique = new Set(record.checks.filter(function (check) {return check.state !== 'PASS';}).map(function (check) {return check.area;}));
			unique.forEach(function (area) {categories.set(area, (categories.get(area) || 0) + 1);});
		});
		categories.forEach(function (count, area) {lines.push(area + ': ' + count + ' face(s) failed or not checked');});
		if (!categories.size) lines.push('None');
		lines.push('', 'FAILED FACES', '------------');
		var heading = function (record) {return 'Row ' + record.identity.row + ' | ' + record.identity.imageName + ' | ' + record.identity.face;};
		if (!failed.length) lines.push('None');
		failed.forEach(function (record) {
			lines.push(heading(record));
			record.checks.filter(function (check) {return check.state !== 'PASS';}).forEach(function (check) {
				lines.push('  [' + check.state + '] ' + check.area + ': ' + check.detail);
			});
			record.failures.forEach(function (fit) {
				lines.push('  Text / ' + fit.field + ': ' + textFailureReason(fit) +
					(fit.overLimit ? '; ' + (fit.limit-fit.printPt).toFixed(3) + ' pt below minimum' : '') +
					(fit.failed ? '; exact further reduction unknown' : ''));
			});
		});
		lines.push('', 'ALL FACES — DETAILED CHECKS', '---------------------------');
		records.slice().sort(function (a,b) {return a.identity.row-b.identity.row || (a.identity.faceKey === 'front' ? -1 : b.identity.faceKey === 'front' ? 1 : 0);}).forEach(function (record) {
			lines.push('', (record.passed ? '[PASS] ' : '[FAIL] ') + heading(record), '  Template: ' + record.template);
			if (record.takePointVersion) lines.push('  Take Point reminder: ' + (record.takePointVersion === 'short' ? 'Short (Ability 3)' : 'Full (Ability)'));
			var print = record.printSize || {status:'unknown',reason:'Final layout not measured.'};
			lines.push('  Minimum printed body text: ' + (print.status === 'measured' ? print.minPt.toFixed(3) + ' pt' : print.status === 'no-body' ? 'No body text' : 'Unknown — ' + (print.reason || 'not measured')));
			record.checks.forEach(function (check) {lines.push('  [' + check.state + '] ' + check.area + ': ' + check.detail);});
			record.fits.forEach(function (fit) {
				var before = record.beforeFits.find(function (item) {return item.key === fit.key;});
				var removed = record.removedFlavor.some(function (item) {return item.key === fit.key;});
				lines.push('    ' + (fit.label || fit.key) + ' [' + fit.key + ']: ' +
					(before ? 'initial −' + before.reduction + ' px' + (Number.isFinite(before.printPt) ? ' (' + before.printPt.toFixed(3) + ' pt)' : '') + (before.failed ? ' (overflow)' : '') + '; ' : '') +
					(removed ? 'flavor removed; ' : '') + 'final −' + fit.reduction + ' px; ' +
					(fit.failed ? 'OVERFLOW at smallest available size; additional reduction unknown' :
					fit.bodyField && Number.isFinite(fit.printPt) ? (fit.printPt < limit ? 'FAIL — ' + (limit-fit.printPt).toFixed(3) + ' pt below minimum' : 'PASS — ' + (fit.printPt-limit).toFixed(3) + ' pt above minimum') : 'No printed body-word size threshold') +
					(Number.isFinite(fit.printPt) ? '; printed minimum ' + fit.printPt.toFixed(3) + ' pt' : '') +
					(fit.obstacles.length ? '; constrained by ' + fit.obstacles.join(', ') : ''));
			});
			record.warnings.forEach(function (warning) {lines.push('  Note: ' + warning);});
		});
		return lines.join('\r\n');
	}

	function facesForResult(result) {
		return result.transform ? ['front', 'back'] : ['single'];
	}

	function batchFaceLabel(face) {
		return face === 'front' ? 'Front' : face === 'back' ? 'Back' : 'Single face';
	}

	// The mapped primary fields no longer carry altName/altArtFile after a
	// successful build. Use the corresponding face's actual mapped fields;
	// raw alternate columns are the fallback for CSV validation failures.
	function batchReportIdentity(job, face) {
		var fields = job.result.fields || {};
		var alternate = job.result.alternateFields || {};
		var frontName = String(fields.name || '').trim();
		var backName = String(alternate.name || fields.altName || '').trim();
		var cardName = (face === 'back' ? backName || frontName : frontName) || 'Row ' + (job.rowIndex + 2);
		// Double-faced cards share the Card ID but have their own face name.
		// Preserve custom output filenames for ordinary single-faced cards.
		var requestedName = String(face === 'single' ? fields.outputFilename || cardName : cardName).trim().replace(/\.png$/i, '');
		var cardId = String(fields.cardId || '').trim();
		if (cardId && requestedName !== cardId && !requestedName.startsWith(cardId + ' ') &&
			!requestedName.startsWith(cardId + '-') && !requestedName.startsWith(cardId + '_')) {
			requestedName = cardId + ' ' + requestedName;
		}
		var safeCardName = sanitizeBaseName(requestedName, 'Card-' + (job.rowIndex + 2));
		return {
			row:job.rowIndex + 2,
			rowIndex:job.rowIndex,
			name:cardName,
			imageName:safeCardName + '.png',
			artFile:face === 'back' ? (alternate.artFile || fields.altArtFile || fields.artFile || '') : (fields.artFile || ''),
			face:batchFaceLabel(face),
			faceKey:face
		};
	}

	function currentMinimumTextFailures(identity, limit) {
		limit = productionLimit(limit);
		var fits = snapshotConformanceFits(), byKey = new Map(fits.map(function(fit){return [fit.key,fit];}));
		return Object.keys(card.text || {}).flatMap(function(key) {
			var field=card.text[key], fit=byKey.get(key);
			if (field.hidden || !String(field.text||'').trim()) return [];
			var body=conformanceBodyField(key,field), words=String(field.text||'').replace(/{[^{}]*}/g,'').trim() || /{ruby:/i.test(field.text);
			var unmeasured=!fit || (body && words && !Number.isFinite(fit.printPt));
			var overLimit=!!(fit && body && Number.isFinite(fit.printPt) && fit.printPt < limit);
			if (!unmeasured && !overLimit && !fit?.failed) return [];
			return [Object.assign({},identity,{body:body,field:fit?.label || field.name || key,reduction:fit?.reduction || 0,
				roomReason:card.version==='dungeonModules'?window.DungeonModules?.fitReason?.():null,limit:limit,printPt:fit?.printPt ?? null,failed:!!fit?.failed,overLimit:overLimit,unmeasured:unmeasured,obstacles:fit?.obstacles || []})];
		});
	}

	function textFailureReason(failure) {
		if (failure.failed) return failure.obstacles.length
			? 'still overlaps ' + failure.obstacles.join(' and ') + ' at the smallest available size'
			: 'still exceeds its text box at the smallest available size';
		if (failure.unmeasured) return 'rendered text size could not be verified';
		return (failure.printPt < HARD_MINIMUM_PT ? 'below 6.5 pt hard minimum, cannot retry; ' : '') + 'needs −' + failure.reduction + ' px; printed ' + failure.printPt.toFixed(3) + ' pt; minimum ' + failure.limit + ' pt'+(failure.roomReason?' (shared font limited by '+failure.roomReason+')':'');
	}

	function isRetryableTextFailure(failures) {
		return failures.length > 0 && failures.every(function (failure) {
			return Number.isFinite(failure.printPt) && failure.printPt >= HARD_MINIMUM_PT && failure.overLimit && !failure.failed && !failure.unmeasured;
		});
	}

	function askBatchRetry(retryEntries, textFailures, otherFailures, exportedImages, originalMinimum) {
		var minimum = Math.min(...retryEntries.flatMap(function(entry){return entry.failures.map(function(failure){return failure.printPt;});}));
		return new Promise(function (resolve) {
			var dialog = document.createElement('dialog');
			dialog.style.cssText = 'max-width:min(560px,90vw);max-height:85vh;overflow:auto;padding:24px;color:CanvasText;background:Canvas;border:1px solid #888;border-radius:8px;';
			var title = document.createElement('h2');
			title.textContent = 'Batch complete — retry font-size failures?';
			var summary = document.createElement('p');
			summary.textContent = exportedImages + ' image(s) exported. ' + retryEntries.length +
				' image(s) can be retried with a smaller printed font. Smallest required size: ' + minimum.toFixed(3) +
				' pt (original minimum: ' + originalMinimum + ' pt). Other errors will remain skipped.';
			var form = document.createElement('form');
			var label = document.createElement('label');
			label.textContent = 'New minimum printed body-text size (pt, minimum 6.5)';
			label.htmlFor = 'csv-retry-font-limit';
			var input = document.createElement('input');
			input.id = label.htmlFor;
			input.type = 'number';
			input.min = HARD_MINIMUM_PT;
			input.max = originalMinimum;
			input.step = 0.001;
			input.required = true;
			input.value = Math.max(HARD_MINIMUM_PT, Math.floor(minimum*1000)/1000);
			input.style.cssText = 'display:block;margin:8px 0 16px;width:120px;';
			var details = document.createElement('details');
			var heading = document.createElement('summary');
			heading.textContent = 'Show all failed card names and reasons';
			var list = document.createElement('ul');
			var grouped = new Map();
			textFailures.concat(otherFailures).forEach(function (failure) {
				var key = failure.rowIndex + ':' + failure.faceKey;
				if (!grouped.has(key)) grouped.set(key, {identity:failure,reasons:[]});
				grouped.get(key).reasons.push(failure.field ? failure.field + ': ' + textFailureReason(failure) : failure.message);
			});
			grouped.forEach(function (item) {
				var li = document.createElement('li');
				li.textContent = item.identity.imageName + ' — ' + item.reasons.join('; ');
				list.appendChild(li);
			});
			details.append(heading, list);
			var actions = document.createElement('div');
			actions.style.cssText = 'display:flex;gap:12px;flex-wrap:wrap;margin-top:20px;';
			var retry = document.createElement('button');
			retry.type = 'submit';
			retry.textContent = 'Retry skipped images';
			var skip = document.createElement('button');
			skip.type = 'button';
			skip.textContent = 'Finish without retry';
			actions.append(retry, skip);
			form.append(label, input, details, actions);
			dialog.append(title, summary, form);
			function finish(value) {
				dialog.close();
				dialog.remove();
				resolve(value);
			}
			form.addEventListener('submit', function (event) {
				event.preventDefault();
				var limit = Number(input.value);
				if (Number.isFinite(limit) && limit >= HARD_MINIMUM_PT && limit < originalMinimum) finish(limit);
			});
			skip.addEventListener('click', function () { finish(null); });
			dialog.addEventListener('cancel', function (event) { event.preventDefault(); finish(null); });
			document.body.appendChild(dialog);
			dialog.showModal();
		});
	}

	function askBatchSetup(totalCards, conformanceOnly) {
		return new Promise(function (resolve) {
			var dialog = document.createElement('dialog');
			dialog.style.cssText = 'max-width:min(520px,90vw);max-height:85vh;overflow:auto;padding:24px;color:CanvasText;background:Canvas;border:1px solid #888;border-radius:8px;';
			dialog.setAttribute('aria-labelledby', 'csv-batch-setup-title');
			var title = document.createElement('h2');
			title.id = 'csv-batch-setup-title';
			title.textContent = conformanceOnly ? 'Conformance batch setup' : 'Batch export setup';
			var summary = document.createElement('p');
			summary.textContent = totalCards + ' card face(s) queued. Front and back faces count separately.';
			var form = document.createElement('form');
			var checkboxLabel = document.createElement('label');
			checkboxLabel.style.cssText = 'display:flex;align-items:center;gap:8px;margin:16px 0;';
			var checkbox = document.createElement('input');
			checkbox.type = 'checkbox';
			checkbox.id = 'csv-batch-staged';
			checkboxLabel.append(checkbox, document.createTextNode('Batch in stages'));
			var sizeLabel = document.createElement('label');
			sizeLabel.htmlFor = 'csv-batch-stage-size';
			sizeLabel.textContent = 'Cards per stage';
			var input = document.createElement('input');
			input.id = sizeLabel.htmlFor;
			input.type = 'number';
			input.min = 1;
			input.max = totalCards;
			input.step = 1;
			input.required = true;
			input.disabled = true;
			input.value = Math.min(50, totalCards);
			input.style.cssText = 'display:block;margin:8px 0 12px;width:140px;';
			var estimate = document.createElement('p');
			estimate.setAttribute('aria-live', 'polite');
			function updateEstimate() {
				input.disabled = !checkbox.checked;
				var size = Number(input.value);
				if (!checkbox.checked) estimate.textContent = 'Export all images in one batch (existing chunk grouping applies).';
				else if (!Number.isSafeInteger(size) || size < 1 || size > totalCards) estimate.textContent = 'Enter a whole number from 1 to ' + totalCards + '.';
				else {
					var count = Math.ceil(totalCards / size);
					var last = totalCards - ((count - 1) * size);
					estimate.textContent = count + ' stage(s), with ' + last + ' image(s) in the final stage. Stages run automatically and save their ZIP files before the next stage starts.';
				}
			}
			checkbox.addEventListener('change', updateEstimate);
			input.addEventListener('input', updateEstimate);
			updateEstimate();
			var actions = document.createElement('div');
			actions.style.cssText = 'display:flex;gap:12px;flex-wrap:wrap;margin-top:20px;';
			var start = document.createElement('button');
			start.type = 'submit';
			start.textContent = 'Start batch';
			var cancel = document.createElement('button');
			cancel.type = 'button';
			cancel.textContent = 'Cancel';
			actions.append(start, cancel);
			var ptLabel = document.createElement('label');
			ptLabel.textContent = 'Minimum printed body-text size (pt, minimum 6.5)';
			ptLabel.htmlFor = 'csv-batch-minimum-pt';
			var ptInput = document.createElement('input');
			ptInput.id = ptLabel.htmlFor;
			ptInput.type = 'number'; ptInput.min = HARD_MINIMUM_PT; ptInput.step = 0.001; ptInput.required = true;
			ptInput.value = activeCSVMinimumPt();
			ptInput.style.cssText = 'display:block;margin:8px 0 12px;width:140px;';
			form.append(ptLabel, ptInput);
			if (!conformanceOnly) form.append(checkboxLabel, sizeLabel, input, estimate);
			form.append(actions);
			dialog.append(title, summary, form);
			function finish(value) {
				dialog.close();
				dialog.remove();
				resolve(value);
			}
			form.addEventListener('submit', function (event) {
				event.preventDefault();
				var size = Number(input.value);
				var minimumPt = Number(ptInput.value);
				if (!Number.isFinite(minimumPt) || minimumPt < HARD_MINIMUM_PT) return;
				if (conformanceOnly || !checkbox.checked) finish({stageSize:null,minimumPt:minimumPt});
				else if (Number.isSafeInteger(size) && size >= 1 && size <= totalCards) finish({stageSize:size,minimumPt:minimumPt});
			});
			cancel.addEventListener('click', function () { finish(null); });
			dialog.addEventListener('cancel', function (event) { event.preventDefault(); finish(null); });
			document.body.appendChild(dialog);
			dialog.showModal();
		});
	}

	// Use CSV image order for stage boundaries, including skipped rows. Retry
	// stages use only the compacted list of eligible skipped images.
	function planBatchStages(entries, stageSize, total, isRetry) {
		var size = stageSize || Math.max(1, total);
		var stages = Array.from({length:Math.ceil(total / size)}, function (_, index) {
			return {number:index + 1, total:Math.min(size, total - index * size), entries:[]};
		});
		entries.forEach(function (entry, index) {
			var imageIndex = isRetry ? index : entry.imageIndex;
			stages[Math.floor(imageIndex / size)].entries.push(entry);
		});
		return stages;
	}

	function batchExportReport(preflight, failedCards, warningCards, exportedImages, totalCards, retrySummary, stageSize, minimumPt, conformance) {
		var lines = [
			conformance ? 'CardConjurer CSV Conformance Report' : 'CardConjurer CSV Batch Export Report',
			'Generated: ' + new Date().toLocaleString(),
			'',
			'Summary',
			'-------',
			'CSV card images checked: ' + totalCards,
			'Minimum printed body text: ' + minimumPt + ' pt',
			(conformance ? 'Images passing checks: ' : 'Images exported: ') + exportedImages,
			(conformance ? 'Images failing checks: ' : 'Images skipped: ') + (totalCards - exportedImages),
			''
		];

		if (conformance) {
			lines.push('No PNG images or ZIP files were generated.',
				'Minimum printed body text: ' + minimumPt + ' pt',
				'Font-size retry candidates: ' + conformance.count,
				'Smallest required retry point size: ' + (conformance.count ? conformance.minimum + ' pt' : 'None'), '');
		}
		if (stageSize) {
			lines.push('Staged batch', '------------',
				'Maximum card images per stage: ' + stageSize,
				'Initial stages: ' + Math.ceil(totalCards / stageSize), '');
		}

		if (retrySummary) {
			lines.push('Font-size retry', '---------------',
				'Original minimum printed body text: ' + minimumPt + ' pt',
				'Smallest required printed size among retryable images: ' + retrySummary.minimum.toFixed(3) + ' pt',
				'Retry limit: ' + (retrySummary.limit === null ? 'declined' : retrySummary.limit + ' pt'),
				'Images recovered: ' + retrySummary.recovered + ' of ' + retrySummary.count, '');
		}

		if (preflight.failures.length) {
			lines.push(conformance ? 'Text fit / production limit (would be skipped)' : 'Text fit / production limit (image skipped)', '--------------------------------');
			preflight.failures.forEach(function (failure) {
				var obstacle = textFailureReason(failure);
				lines.push('- Row ' + failure.row + ' | Card: ' + failure.name +
					' | Image: ' + failure.imageName +
					(failure.artFile ? ' | Art File: ' + failure.artFile : '') +
					' | Face: ' + failure.face + ' | Field: ' + failure.field + ' | ' + obstacle);
			});
			lines.push('');
		}

		if (preflight.validationFailures.length) {
			lines.push(conformance ? 'Preflight errors (would be skipped)' : 'Preflight errors (image skipped)', '--------------------------------');
			preflight.validationFailures.forEach(function (failure) {
				lines.push('- Row ' + failure.row + ' | Card: ' + failure.name +
					' | Image: ' + failure.imageName +
					(failure.artFile ? ' | Art File: ' + failure.artFile : '') +
					' | Face: ' + failure.face + ' | ' + failure.message);
			});
			lines.push('');
		}

		if (failedCards.length) {
			lines.push(conformance ? 'Render errors (would be skipped)' : 'Render errors (image skipped)', '-----------------------------');
			failedCards.forEach(function (failure) {
				lines.push('- Row ' + failure.row + ' | Card: ' + failure.name +
					' | Image: ' + failure.imageName +
					(failure.artFile ? ' | Art File: ' + failure.artFile : '') +
					' | Face: ' + failure.face + ' | ' + failure.message);
			});
			lines.push('');
		}

		if (warningCards.length) {
			lines.push('Warnings', '--------');
			warningCards.forEach(function (warning) {
				lines.push('- Row ' + warning.row + ' | Card: ' + warning.name +
					' | Image: ' + warning.imageName +
					(warning.artFile ? ' | Art File: ' + warning.artFile : '') +
					' | Face: ' + warning.face + ' | ' + warning.message);
			});
			lines.push('');
		}

		return lines.join('\r\n');
	}

	async function restoreSelectedCSVCard(rowIndex, selectedFace) {
		if (rowIndex === null) {
			return;
		}
		var selectedResult = buildCard(rowIndex);
		var restoreFace = selectedFace === 'back' && selectedResult.transform ? 'back' :
			(selectedResult.transform ? 'front' : 'single');
		var prepared = await prepareBatchCard({result:selectedResult}, restoreFace, null, activeCSVMinimumPt(), true);
		window.lastCSVPreview = prepared.renderResult;
		showCSVPreviewStatus(selectedResult,prepared.renderResult,restoreFace,rowIndex);
	}

	function batchFaceCanvas(data,result) {
		var source=cardImageExportCanvas();
		var boss=data.version==='battle' && (data.bossFrameSettings ||
			/boss/i.test(result?.appliedTemplateName || result?.fields?.template || '') ||
			(data.frames||[]).some(frame=>/\bboss\b|\bbattle\s+(?:pipeline|pinline)/i.test(frame.name||'')));
		if(!boss)return source;
		// Reverse the normal export orientation without touching the editor canvas.
		var output=document.createElement('canvas');
		output.width=source.width;
		output.height=source.height;
		var ctx=output.getContext('2d');
		ctx.setTransform(-1,0,0,-1,output.width,output.height);
		ctx.drawImage(source,0,0);
		return output;
	}

	function batchMarginCanvas(source,extension,data) {
		// cardImageExportCanvas has already rotated landscape faces to portrait.
		if (!extension) return source;
		var w=Math.min(data.width,data.height), h=Math.max(data.width,data.height);
		var inset=Math.round(w/20); // 1/8 inch at the 2.5 inch trim width
		var output=document.createElement('canvas');
		output.width=w+2*inset;
		output.height=h+2*inset;
		var ctx=output.getContext('2d');
		ctx.fillStyle='#000';
		ctx.fillRect(0,0,output.width,output.height);
		// Center an existing bleed without adding it to the trim dimensions.
		ctx.drawImage(source,Math.round((output.width-source.width)/2),Math.round((output.height-source.height)/2));
		// Generic Margins uses 66px and 60px around its 1500x2100 opening.
		var x=Math.round(w*.044),y=Math.round(h/35);
		ctx.drawImage(extension,inset-x,inset-y,w+2*x,h+2*y);
		return output;
	}

	async function exportBatch(conformanceOnly) {
		conformanceOnly = conformanceOnly === true;
		var status = document.querySelector('#csv-batch-status');
		var progress = document.querySelector('#csv-batch-progress');
		var button = document.querySelector('#csv-batch-export');
		var conformanceButton = document.querySelector('#csv-batch-conformance');
		if (button.disabled || conformanceButton?.disabled) return;
		if (csvPreviewInProgress) {status.textContent='Wait for the current card preview to finish fitting.';return;}
		var rowErrors = new Map();
		var globalErrors = [];
		CSVImporter.getValidationErrors().forEach(function (message) {
			var match = /^Row (\d+)\b/.exec(message);
			if (!match) globalErrors.push(message);
			else {
				var index = Number(match[1]) - 2;
				if (!rowErrors.has(index)) rowErrors.set(index, []);
				rowErrors.get(index).push(message);
			}
		});
		if (globalErrors.length) {
			status.textContent = 'Resolve the CSV-wide validation issues before exporting: ' + globalErrors.join(' ');
			if (conformanceOnly) {
				var errorsReport = ['CardConjurer CSV Conformance Report', 'CSV-wide validation errors — no cards checked.', '', ...globalErrors].join('\r\n');
				downloadBlob(new Blob([errorsReport], {type:'text/plain;charset=utf-8'}), 'CSV Conformance Report.txt');
			}
			return;
		}
		if (!conformanceOnly && typeof JSZip === 'undefined') {
			status.textContent = 'The offline ZIP library did not load. Reload the page and try again.';
			return;
		}

		try { await prepareCSVSetSymbolSetup(); }
		catch (error) {
			status.textContent = error.message;
			if (conformanceOnly) downloadBlob(new Blob(['CardConjurer CSV Conformance Report\r\nBatch setup error — no cards checked.\r\n' + status.textContent], {type:'text/plain;charset=utf-8'}), 'CSV Conformance Report.txt');
			return;
		}
		if (button.disabled || conformanceButton?.disabled) return;
		if (csvPreviewInProgress) {status.textContent='Wait for the current card preview to finish fitting.';return;}
		var csvState = CSVImporter.getState();
		var defaultSetSymbolCode = csvDefaultSetSymbolCode();
		var defaultArtistCredit = csvDefaultArtistCredit();
		var entries = [];
		var totalCards = 0;
		var preflight = {failures:[], validationFailures:[]};
		var failedCards = [];
		var warningCards = [];
		var conformanceRecords = [];
		var usedNamesByChunk = new Map();
		for (var rowIndex = 0; rowIndex < csvState.rows.length; rowIndex++) {
			var mapped = collectMappedRow(csvState, rowIndex);
			if (!shouldIncludeRow(mapped.fields)) continue;
			var chunkName = String(mapped.fields.chunk || '').trim() || 'Unassigned';
			if (!usedNamesByChunk.has(chunkName)) usedNamesByChunk.set(chunkName, Object.create(null));
			var usedCardNames = usedNamesByChunk.get(chunkName);
			var job = {rowIndex:rowIndex, defaultSetSymbolCode:defaultSetSymbolCode, defaultArtistCredit:defaultArtistCredit, result:{fields:mapped.fields, transform:parseBoolean(mapped.fields.transform)}};
			var buildError = rowErrors.has(rowIndex) ? new Error(rowErrors.get(rowIndex).join(' ')) : null;
			if (!buildError) {
				try {
					job.result = buildCard(rowIndex);
				} catch (error) {
					buildError = error;
				}
			}
			for (var face of facesForResult(job.result)) {
				totalCards++;
				var identity = batchReportIdentity(job, face);
				identity.imageName = uniqueFileName(identity.imageName.replace(/\.png$/i, ''), '.png', usedCardNames);
				if (buildError) {
					preflight.validationFailures.push(Object.assign({}, identity, {message:buildError.message || 'could not build card'}));
					if (conformanceOnly) conformanceRecords.push({identity:identity,template:mapped.fields.template || mapped.fields.frameType || 'Unknown',
						checks:[{area:'CSV / template validation',state:'FAIL',detail:buildError.message || 'could not build card'},
						{area:'Set code / set symbol / art / text fit',state:'NOT CHECKED',detail:'Card could not be built.'}],
						fits:[],beforeFits:[],removedFlavor:[],failures:[],warnings:[],passed:false,retryable:false});
				} else {
					entries.push({job:job, face:face, identity:identity, chunkName:chunkName, imageIndex:totalCards - 1});
				}
			}
		}
		if (!totalCards) {
			status.textContent = 'No CSV rows are marked for inclusion.';
			if (conformanceOnly) downloadBlob(new Blob(['CardConjurer CSV Conformance Report\r\nNo CSV rows are marked for inclusion.'], {type:'text/plain;charset=utf-8'}), 'CSV Conformance Report.txt');
			return;
		}

		var selectedRow = document.querySelector('#csv-card-preview-row');
		var selectedRowIndex = selectedRow && selectedRow.value !== '' ? Number(selectedRow.value) : null;
		var selectedFaceElement = document.querySelector('#csv-card-preview-face');
		var selectedFace = selectedFaceElement ? selectedFaceElement.value : 'front';
		button.disabled = true;
		var marginToggle=document.querySelector('#csv-batch-margin'),extension=null;
		var addMargin=!conformanceOnly && !!marginToggle?.checked;
		if(marginToggle)marginToggle.disabled=true;
		if (conformanceButton) conformanceButton.disabled = true;
		var directoryHandle = null;
		var usesFolderPicker = !conformanceOnly && typeof window.showDirectoryPicker === 'function';
		var usedZipNames = Object.create(null);
		var exportedImages = 0;
		var exportedZipCount = 0;
		var retrySummary = null;
		var stageSize = null;
		var minimumPt = DEFAULT_BATCH_MINIMUM_PT;

		async function runPass(passEntries, limit, isRetry) {
			var retryEntries = [];
			var completed = 0;
			var passTotal = isRetry ? passEntries.length : totalCards;
			progress.max = passTotal;
			progress.value = completed;
			var stages = planBatchStages(passEntries, stageSize, passTotal, isRetry);
			var digits = Math.max(2, String(stages.length).length);
			for (var stage of stages) {
				var stageLabel = stageSize ? 'Stage ' + stage.number + ' of ' + stages.length + ' — ' : '';
				var stageSuffix = stageSize ? ' - Stage ' + String(stage.number).padStart(digits, '0') : '';
				var stageCompleted = stage.total - stage.entries.length;
				completed += stageCompleted;
				progress.value = completed;
				var chunks = new Map();
				stage.entries.forEach(function (entry) {
					if (!chunks.has(entry.chunkName)) chunks.set(entry.chunkName, []);
					chunks.get(entry.chunkName).push(entry);
				});
				for (var chunkEntry of chunks) {
					var rawChunkName = chunkEntry[0];
					var zip = conformanceOnly ? null : new JSZip();
					var addedCards = 0;
					for (var entry of chunkEntry[1]) {
						var identity = entry.identity;
						status.textContent = stageLabel + (conformanceOnly ? 'Checking ' : isRetry ? 'Retrying ' : 'Rendering ') +
							(stageSize ? (stageCompleted + 1) + ' of ' + stage.total + ' (' + (completed + 1) + '/' + passTotal + ' overall)' : (completed + 1) + ' of ' + passTotal) +
							': ' + identity.name + ' (' + identity.face + ')…';
						if (conformanceOnly) {
							var record;
							try { record = await inspectConformanceFace(entry, limit); }
							catch (error) { record = {identity:identity,template:'Unknown',checks:[{area:'Conformance',state:'FAIL',detail:error.message || String(error)},
								{area:'Remaining checks',state:'NOT CHECKED',detail:'Unexpected diagnostic error.'}],fits:[],beforeFits:[],removedFlavor:[],failures:[],warnings:[],passed:false,retryable:false}; }
							conformanceRecords.push(record);
							if (record.passed) addedCards++;
							completed++; stageCompleted++; progress.value = completed;
							continue;
						}
						try {
							var prepared = await prepareBatchCard(entry.job, entry.face, null, minimumPt);
							var failures = currentMinimumTextFailures(identity, limit);
							if (failures.length) {
								preflight.failures.push.apply(preflight.failures, failures);
								if (isRetryableTextFailure(failures)) {
									retryEntries.push(Object.assign({}, entry, {failures:failures}));
								}
							}
							var warnings = prepared.warnings.slice();
							if (!failures.length) {
								warnings.push(...(window.CardTextCollisionWarnings || []).filter(function (warning) {
									return !/CSV minimum printed body text is /.test(warning);
								}));
							}

							if (warnings.length) {
								warningCards.push(Object.assign({}, identity, {message:[...new Set(warnings)].join(' ')}));
							}
							if (!failures.length) {
								if (conformanceOnly) {
									// Test for a tainted canvas without encoding or saving any PNG.
									cardCanvas.getContext('2d').getImageData(0, 0, 1, 1);
								} else {
									var pngBlob = await canvasToBlob(batchMarginCanvas(batchFaceCanvas(card,prepared.renderResult),extension,card));
									zip.file(identity.imageName, pngBlob);
								}
								addedCards++;
							}
						} catch (error) {
							console.error('CSV batch face failed:', identity.row, identity.face, error);
							failedCards.push(Object.assign({}, identity, {message:error.message || 'render failed'}));
						}
						completed++;
						stageCompleted++;
						progress.value = completed;
					}
					if (conformanceOnly) {
						exportedImages += addedCards;
					} else if (addedCards) {
						var safeChunkName = sanitizeBaseName(rawChunkName, 'Unassigned') + (isRetry ? ' - Retry' : '') + stageSuffix;
						var zipName = uniqueFileName(safeChunkName, '.zip', usedZipNames);
						status.textContent = stageLabel + 'Packaging ' + zipName + '…';
						var zipBlob = await zip.generateAsync({type:'blob', compression:'STORE'});
						if (usesFolderPicker && directoryHandle) {
							await writeBlobToDirectory(directoryHandle, zipName, zipBlob);
						} else {
							downloadBlob(zipBlob, zipName);
							await new Promise(function (resolve) { setTimeout(resolve, 300); });
						}
						exportedImages += addedCards;
						exportedZipCount++;
					}
				}
			}
			return retryEntries;
		}

		try {
			{
				status.textContent = 'Configure the batch.';
				var setup = await askBatchSetup(totalCards, conformanceOnly);
				if (!setup) {
					status.textContent = 'Batch export canceled.';
					return;
				}
				stageSize = setup.stageSize;
				minimumPt = setup.minimumPt;
				window.CardTextProductionMinimumPt = minimumPt;
			}
			if (usesFolderPicker) {
				try {
					status.textContent = 'Choose the folder where the chunk ZIP files should be saved.';
					directoryHandle = await window.showDirectoryPicker({mode:'readwrite'});
				} catch (error) {
					if (error && error.name === 'AbortError') {
						status.textContent = 'Batch export canceled.';
						return;
					}
					console.warn('Folder picker unavailable; using browser downloads instead.', error);
					usesFolderPicker = false;
				}
			}
			if(addMargin){
				extension=new Image();
				extension.src='/img/frames/margins/blackBorderExtension.png';
				try { await extension.decode(); }
				catch(error){throw new Error('Could not load the ⅛-inch Black Extension margin template.');}
			}
			var retryEntries = await runPass(entries, minimumPt, false);
			if (conformanceOnly) {
				var reportText = detailedConformanceReport(conformanceRecords, totalCards, minimumPt);
				downloadBlob(new Blob([reportText], {type:'text/plain;charset=utf-8'}), 'CSV Conformance Report.txt');
				status.textContent = 'Conformance complete: ' + exportedImages + ' passed, ' + (totalCards - exportedImages) + ' failed. See CSV Conformance Report.txt. No images exported.';
				return;
			}
			if (retryEntries.length) {
				var minimum = Math.min(...retryEntries.flatMap(function(entry){return entry.failures.map(function(failure){return failure.printPt;});}));
				status.textContent = 'Initial batch complete. ' + exportedImages + ' exported; ' + retryEntries.length + ' font-size retry candidate(s).';
				var limit = await askBatchRetry(retryEntries, preflight.failures,
					preflight.validationFailures.concat(failedCards), exportedImages, minimumPt);
				retrySummary = {minimum:minimum, limit:limit, recovered:0, count:retryEntries.length};
				if (limit !== null) {
					var retryIdentities = new Set(retryEntries.map(function (entry) {
						return entry.identity.rowIndex + ':' + entry.identity.faceKey;
					}));
					preflight.failures = preflight.failures.filter(function (failure) {
						return !retryIdentities.has(failure.rowIndex + ':' + failure.faceKey);
					});
					warningCards = warningCards.filter(function (warning) {
						return !retryIdentities.has(warning.rowIndex + ':' + warning.faceKey);
					});
					var exportedBeforeRetry = exportedImages;
					await runPass(retryEntries, limit, true);
					retrySummary.recovered = exportedImages - exportedBeforeRetry;
				}
			}
			var hasReportContent = preflight.failures.length || preflight.validationFailures.length ||
				failedCards.length || warningCards.length || retrySummary || stageSize;
			if (hasReportContent) {
				var reportText = batchExportReport(preflight, failedCards, warningCards, exportedImages, totalCards, retrySummary, stageSize, minimumPt);
				var reportBlob = new Blob([reportText], {type:'text/plain;charset=utf-8'});
				var reportName = 'CSV Batch Export Report.txt';
				if (usesFolderPicker && directoryHandle) {
					await writeBlobToDirectory(directoryHandle, reportName, reportBlob);
				} else {
					downloadBlob(reportBlob, reportName);
				}
			}
			var skippedImages = totalCards - exportedImages;
			var resultMessage = 'Finished: ' + exportedImages + ' image(s) exported across ' + exportedZipCount + ' ZIP file(s).';
			if (stageSize) resultMessage += ' Initial batch completed in ' + Math.ceil(totalCards / stageSize) + ' stage(s).';
			if (retrySummary && retrySummary.limit !== null) resultMessage += ' Recovered ' + retrySummary.recovered + ' image(s) in retry ZIPs.';
			if (skippedImages) resultMessage += ' Skipped ' + skippedImages + ' image(s); see CSV Batch Export Report.txt for details.';
			if (failedCards.length) resultMessage += ' Render failures: ' + failedCards.length + '.';
			if (warningCards.length) resultMessage += ' Text warnings: ' + warningCards.length + '.';
			if (!usesFolderPicker && exportedZipCount > 1) resultMessage += ' Allow multiple downloads if your browser blocks ZIPs.';
			status.textContent = resultMessage;
		} catch (error) {
			console.error('CSV batch export failed:', error);
			status.textContent = error.message || 'CSV batch export failed.';
		} finally {
			try { await restoreSelectedCSVCard(selectedRowIndex, selectedFace); }
			catch (error) { console.warn('Could not restore selected CSV preview:', error); }
			button.disabled = false;
			if(marginToggle)marginToggle.disabled=false;
			if (conformanceButton) conformanceButton.disabled = false;
		}
	}

	// Retain original CSV row indices: the back-face dropdown is a filtered
	// view of the imported rows, not a newly numbered list.
	function updateCSVPreviewRows(faceChanged) {
		var csvState=CSVImporter.getState();
		var selector=document.querySelector('#csv-card-preview-row');
		if(!selector)return;
		var back=document.querySelector('#csv-card-preview-face')?.value==='back';
		var previous=selector.value;
		var nameColumn=csvState.mappings.lastIndexOf('field:name');
		var altNameColumn=csvState.mappings.lastIndexOf('field:altName');
		var transformColumn=csvState.mappings.lastIndexOf('field:transform');
		selector.innerHTML='';
		var count=0;
		csvState.rows.forEach(function(row,index){
			if(back&&(transformColumn<0||!parseBoolean(row[transformColumn])))return;
			var name=nameColumn>=0?String(row[nameColumn]||'').trim():'';
			var altName=altNameColumn>=0?String(row[altNameColumn]||'').trim():'';
			var option=document.createElement('option');
			option.value=String(index);
			option.textContent='Row '+(index+2)+(back&&altName?': '+altName+(name&&name!==altName?' (front: '+name+')':''):(name?': '+name:''));
			selector.appendChild(option);count++;
		});
		selector.disabled=!count;
		if(!count){
			var empty=document.createElement('option');
			empty.value='';empty.textContent=back?'No cards with back faces':'No imported cards';empty.disabled=true;
			selector.appendChild(empty);selector.value='';
		}else if(Array.from(selector.options).some(function(option){return option.value===previous;}))selector.value=previous;
		if(faceChanged){
			var status=document.querySelector('#csv-card-preview-status');
			if(status)status.textContent=!count?(back?'No imported rows are marked Transform = TRUE.':'No imported cards.'):(back?count+' back face(s) available. Select a card to preview.':count+' card(s) available. Select a card to preview.');
		}
	}

	function csvChanged() {
		// The asset library refreshes the selector when its asynchronous load finishes.
		Promise.resolve(window.FrameProjectStore?.ready?.()).then(function() {refreshCSVSetSymbolFamilies(true);});
		updateCSVPreviewRows(false);
	}
	// Capture the change before any inline preview handler, so the selected
	// CSV index always belongs to the newly chosen face type.
	document.addEventListener('change',function(event){
		if(event.target?.id==='csv-card-preview-face')updateCSVPreviewRows(true);
	},true);

	function captureTemplate() {
		var status = document.querySelector('#csv-template-status');
		if (!window.card || !card.text) {
			if (status) {
				status.textContent = 'Load a frame version before capturing the template.';
			}
			return;
		}
		templateCard = cloneSerializableCard(card);
		var grayscale = document.querySelector('#grayscale-art');
		templateCard.csvFeatureDefaults = {
			artGrayscale: grayscale ? grayscale.checked : false
		};
		if (status) {
			status.textContent = 'Captured template: ' + (card.version || 'current card layout') + '.';
		}
	}

	async function previewSelectedRow() {
		var status = document.querySelector('#csv-card-preview-status');
		if (csvPreviewInProgress) return;
		if (document.querySelector('#csv-batch-export')?.disabled || document.querySelector('#csv-batch-conformance')?.disabled) {status.textContent='Wait for the active batch to finish.';return;}
		var errors = CSVImporter.getValidationErrors();
		if (errors.length) {
			status.textContent = 'Resolve the CSV validation issues before previewing a card.';
			return;
		}

		var selector = document.querySelector('#csv-card-preview-row');
		if (!selector || selector.value === '') {
			status.textContent = 'Select a CSV row to preview.';
			return;
		}

		var rowIndex=Number(selector.value);
		var faceSelector = document.querySelector('#csv-card-preview-face');
		var requestedFace = faceSelector ? faceSelector.value : 'front';
		csvPreviewInProgress=true;
		status.textContent='Fitting the selected card at '+activeCSVMinimumPt()+' pt minimum…';
		try {
			await prepareCSVSetSymbolSetup();
			var result = buildCard(rowIndex);
			var face = requestedFace === 'back' ? 'back' : (result.transform ? 'front' : 'single');
			var prepared = await prepareBatchCard({result:result},face,null,activeCSVMinimumPt(),true);
			var renderResult = prepared.renderResult;
			if(card.csvEmbarkLayout && card.dungeonModules?.length){
				const last=card.dungeonModules[card.dungeonModules.length-1];
				const value=card.text?.[last.textKey]?.text||'';
				renderResult.warnings.push('Final room flavor: '+(value.includes('{flavor}') ? value.split('{flavor}').pop() :
					renderResult.textFitting.removedFlavor.length ? 'removed during fitting.' :
					String(renderResult.fields.flavorText||'').trim() ? 'missing from the final room.' : 'no CSV flavor text mapped.'));
			}
			window.lastCSVPreview = renderResult;
			showCSVPreviewStatus(result,renderResult,face,rowIndex);
		} catch (error) {
			status.textContent = error.message || 'The selected row could not be previewed.';
		} finally {csvPreviewInProgress=false;}
	}

	function showCSVPreviewStatus(result,renderResult,face,rowIndex) {
		var status=document.querySelector('#csv-card-preview-status');
		if(!status)return;
		var appliedValues = [
				'Title: ' + ((card.text.title && card.text.title.text) || '(blank)'),
				'Mana: ' + ((card.text.mana && card.text.mana.text) || '(blank)'),
				'Type: ' + ((card.text.type && card.text.type.text) || '(blank)'),
				'Rules: ' + (card.text.rules?.text || card.text.rules2?.text || '(blank)'),
				'P/T: ' + ((card.text.pt && card.text.pt.text) || '(blank)'),
				'Template: ' + (renderResult.appliedTemplateName || (renderResult.appliedBuiltInLayout ? 'CSV built-in layout' : 'captured session fallback')),
				'Frame: ' + (renderResult.appliedFrameType || 'Captured template'),
				'Orientation: ' + (renderResult.appliedOrientation || currentCardOrientation()),
				'Art: ' + (renderResult.appliedArt || 'Captured template art'),
				'Set symbol: ' + (renderResult.appliedSetSymbol || 'Captured template symbol'),
				'Artist: ' + (card.infoArtist || '(blank)'),
				'Custom images: ' + ((renderResult.appliedImageFields || []).length),
				'Feature controls: ' + ((renderResult.appliedFeatures || []).length)
			];
			var faceDescription = result.transform ? (face === 'back' ? 'back face of ' : 'front face of ') : '';
			status.textContent = 'Previewed ' + faceDescription +
				(result.fields.name || 'row ' + (rowIndex + 2)) +
				'. Minimum printed body text: ' + renderResult.textFitting.minimumPt + ' pt. '+ (renderResult.textFitting.takePointVersion ? 'Take Point reminder: '+(renderResult.textFitting.takePointVersion==='short'?'Short (Ability 3)':'Full (Ability)')+'. ' : '') + 'Applied ' + appliedValues.join('; ') + '.' +
				(renderResult.warnings.length ? ' ' + renderResult.warnings.join(' ') : '');
	}


	window.addEventListener('frameassetschanged', function () { refreshCSVSetSymbolFamilies(true); });

	window.addEventListener('frameprojectschanged', function () {
		namedTemplateCache = {};
	});

	window.addEventListener('beforeunload', function () {
		Object.keys(activeImageFieldObjectUrls).forEach(function (key) {
			URL.revokeObjectURL(activeImageFieldObjectUrls[key]);
		});
		activeImageFieldObjectUrls = {};
	});

	function bodyTextExportBlock() {
		const failures=currentMinimumTextFailures({}, HARD_MINIMUM_PT);
		const blocked=failures.find(f=>f.body && (f.unmeasured || f.overLimit));
		return blocked ? blocked.field + ': ' + textFailureReason(blocked) : '';
	}

	window.CSVCardBuilder = {
		bodyTextExportBlock,
		csvChanged: csvChanged,
		refreshSetSymbolFamilies: refreshCSVSetSymbolFamilies,
		selectSetSymbolFamily: selectCSVSetSymbolFamily,
		saveSetSymbolFamily: saveCSVSetSymbolFamily,
		captureTemplate: captureTemplate,
		selectArtFolder: selectArtFolder,
		previewSelectedRow: previewSelectedRow,
		exportBatch: exportBatch,
		buildCard: buildCard
	};
})();
