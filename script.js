// Initialize Firebase using global firebase object (for CDN usage)
const firebaseConfig = {
	apiKey: "AIzaSyD_aUtIPB-w4JjpZIh1DBHEqNCZfReRLog",
	authDomain: "city-plants.firebaseapp.com",
	projectId: "city-plants",
	storageBucket: "city-plants.firebasestorage.app",
	messagingSenderId: "477419246221",
	appId: "1:477419246221:web:18817ed0380975d9d5c8c4",
	measurementId: "G-K5QMDCP8L4"
};

firebase.initializeApp(firebaseConfig);
// Optionally initialize analytics if needed
if (firebase.analytics) {
	firebase.analytics();
}

const auth = firebase.auth();

// Drawing State
const drawingState = {
	mode: null, // 'point' or 'polygon'
	editDocId: null, // To store the doc ID when editing
	markers: [], // Array of L.Marker
	polygonLayer: null, // L.Polygon
	tempLayer: null, // L.layerGroup
	clickOutsideCount: 0
};

let currentUser = null;
let map = null;
const plantLayers = {};

// --- Drawing Logic Helpers ---
let activeModeButtonId = null;

function setModeButton(id) {
	if (activeModeButtonId) {
		const btn = document.getElementById(activeModeButtonId);
		if (btn) btn.classList.remove('active-button');
	}
	if (id) {
		const btn = document.getElementById(id);
		if (btn) btn.classList.add('active-button');
	}
	activeModeButtonId = id;
}

function resetDrawing() {
	try {
		if (drawingState.editDocId && map && plantLayers[drawingState.editDocId]) {
			if (!map.hasLayer(plantLayers[drawingState.editDocId])) {
				plantLayers[drawingState.editDocId].addTo(map);
			}
		}

		drawingState.mode = null;
		drawingState.editDocId = null;
		drawingState.markers = [];
		drawingState.polygonLayer = null;
		if (drawingState.tempLayer) drawingState.tempLayer.clearLayers();
		drawingState.clickOutsideCount = 0;
		setModeButton(null);
		const formContainer = document.getElementById('plant-form-container');
		if (formContainer) formContainer.style.display = 'none';
		const form = document.getElementById('plant-form');
		if (form) form.reset();
	} catch (e) {
		console.error("Error resetting drawing:", e);
	}
}

// --- Auth Helpers ---
function openLoginModal() {
	const modal = document.getElementById('login-modal');
	const loginUI = document.getElementById('login-ui');
	const signupUI = document.getElementById('signup-ui');
	const profileUI = document.getElementById('user-profile-ui');

	if (currentUser) {
		loginUI.style.display = 'none';
		signupUI.style.display = 'none';
		profileUI.style.display = 'block';
		document.getElementById('profile-name').innerText = currentUser.displayName || currentUser.email;
		document.getElementById('profile-email-status').innerText = currentUser.emailVerified ? 'אימייל מאומת ✅' : 'אימייל לא מאומת ❌';
		if (!currentUser.emailVerified) {
			const resendBtn = document.createElement('button');
			resendBtn.innerText = 'שלח אימייל אימות שוב';
			resendBtn.style.marginTop = '5px';
			resendBtn.onclick = () => {
				currentUser.sendEmailVerification().then(() => alert('אימייל נשלח!'));
			};
			document.getElementById('profile-email-status').appendChild(document.createElement('br'));
			document.getElementById('profile-email-status').appendChild(resendBtn);
		}
	} else {
		loginUI.style.display = 'block';
		signupUI.style.display = 'none';
		profileUI.style.display = 'none';
	}
	modal.style.display = 'block';
}

function closeLoginModal() {
	document.getElementById('login-modal').style.display = 'none';
}

// Toolbar button event handlers
window.addEventListener('DOMContentLoaded', () => {
	console.log('Script loaded, initializing map...');
	const map = L.map('map').setView([32.0853, 34.7818], 13);
	const db = firebase.firestore();
	
	// Initialize temp layer for drawing
	drawingState.tempLayer = L.layerGroup().addTo(map);

	console.log('Map object:', map);
	L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
		attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
	}).addTo(map);

	// --- Load Plants from Firestore ---
	let openEditForm = (plant, docId) => {
		// This function will be defined further down, after other helpers are defined,
		// to ensure it has access to them.
	};


	// --- Auth Event Listeners ---
	auth.onAuthStateChanged(user => {
		currentUser = user;
		const loginBtn = document.getElementById('login-btn');
		const myEditsBtn = document.getElementById('my-edits-btn');
		const userInfo = document.getElementById('user-info');

		if (user) {
			loginBtn.innerText = 'התנתק';
			loginBtn.onclick = async () => {
				await auth.signOut();
			};
			if (userInfo) userInfo.innerText = user.displayName || user.email;
			if (myEditsBtn) myEditsBtn.style.display = 'inline-block';
		} else {
			loginBtn.innerText = 'התחבר / הרשם';
			loginBtn.onclick = openLoginModal;
			if (userInfo) userInfo.innerText = '';
			if (myEditsBtn) myEditsBtn.style.display = 'none';
		}

		// Re-bind popups to show/hide owner controls
		Object.values(plantLayers).forEach(layer => {
			if (layer && layer.plantData && layer.docId) {
				bindPopupContent(layer, layer.plantData, layer.docId);
			}
		});
	});
	document.getElementById('close-login-modal').onclick = closeLoginModal;

	document.getElementById('show-signup').onclick = () => {
		document.getElementById('login-ui').style.display = 'none';
		document.getElementById('signup-ui').style.display = 'block';
	};

	document.getElementById('show-login').onclick = () => {
		document.getElementById('signup-ui').style.display = 'none';
		document.getElementById('login-ui').style.display = 'block';
	};

	document.getElementById('login-form').addEventListener('submit', async (e) => {
		e.preventDefault();
		const email = document.getElementById('login-email').value;
		const password = document.getElementById('login-password').value;
		try {
			await auth.signInWithEmailAndPassword(email, password);
			closeLoginModal();
		} catch (err) {
			alert('שגיאה בהתחברות: ' + err.message);
		}
	});

	document.getElementById('signup-form').addEventListener('submit', async (e) => {
		e.preventDefault();
		const email = document.getElementById('signup-email').value;
		const password = document.getElementById('signup-password').value;
		const name = document.getElementById('signup-name').value;
		try {
			const userCredential = await auth.createUserWithEmailAndPassword(email, password);
			await userCredential.user.sendEmailVerification();
			await userCredential.user.updateProfile({ displayName: name });
			
			// Create user document in Firestore
			await db.collection('users').doc(userCredential.user.uid).set({
				name: name,
				email: email,
				createdAt: firebase.firestore.FieldValue.serverTimestamp()
			});

			await userCredential.user.sendEmailVerification();
			alert('נרשמת בהצלחה! נשלח אליך אימייל לאימות החשבון.');
			closeLoginModal();
		} catch (err) {
			alert('שגיאה בהרשמה: ' + err.message);
		}
	});

	document.getElementById('google-login-btn').onclick = async () => {
		const provider = new firebase.auth.GoogleAuthProvider();
		try {
			const result = await auth.signInWithPopup(provider);
			const user = result.user;

			// Create or update user document in Firestore
			await db.collection('users').doc(user.uid).set({
				name: user.displayName,
				email: user.email,
				lastLogin: firebase.firestore.FieldValue.serverTimestamp()
			}, { merge: true });

			closeLoginModal();
		} catch (err) {
			alert('שגיאה בהתחברות עם גוגל: ' + err.message);
		}
	};

	document.getElementById('logout-btn').onclick = async () => {
		await auth.signOut();
		closeLoginModal();
	};

		// Plant form submission handler
		const plantForm = document.getElementById('plant-form');
		if (plantForm) {
			plantForm.addEventListener('submit', async function (e) {
				e.preventDefault();
				try {
					if (drawingState.markers.length === 0) {
						alert('נא לסמן מיקום על המפה');
						return;
					}

	
					const name = document.getElementById('plant-name').value.trim();
					// Location is now handled via drawingState, but we can keep the hidden input for compatibility or store JSON
					const locationData = {
						type: drawingState.markers.length > 1 ? 'Polygon' : 'Point',
						coordinates: drawingState.markers.map(m => {
							const { lat, lng } = m.getLatLng();
							return { lat, lng };
						})
					};
					
					const use = document.getElementById('plant-use').value.trim();
					const info = document.getElementById('plant-info').value.trim();
					const photoFile = document.getElementById('plant-photo').files[0];
					const address = document.getElementById('plant-address').value;

					let photoURL = '';
					if (photoFile) {
						// Upload photo to Firebase Storage
						const storageRef = firebase.storage().ref('plant_photos/' + Date.now() + '_' + photoFile.name);
						const snapshot = await storageRef.put(photoFile);
						photoURL = await snapshot.ref.getDownloadURL();
					}

					const plantData = {
						name,
						location: locationData,
						address,
						use,
						info
					};
					if (photoURL) plantData.photoURL = photoURL;

					if (drawingState.editDocId) {
						// Update existing plant
						await db.collection('plants').doc(drawingState.editDocId).update(plantData);
						drawingState.editDocId = null;
						alert('הצמח עודכן בהצלחה!');
					} else {
						// Save new plant data to Firestore
						plantData.createdBy = currentUser.uid;
						plantData.creatorName = currentUser.displayName || 'Anonymous';
						plantData.createdAt = firebase.firestore.FieldValue.serverTimestamp();
						await db.collection('plants').add(plantData);
						alert('הצמח נוסף בהצלחה!');
					}

					resetDrawing();
				} catch (err) {
					console.error("Error submitting form:", err);
					alert('שגיאה בהוספת צמח: ' + err.message);
				}
			});

			// Delete button handler
			document.getElementById('delete-form-btn').onclick = () => {
				resetDrawing();
			};
		}

	// Zoom buttons
	document.getElementById('zoom-in-btn').onclick = () => map.zoomIn();
	document.getElementById('zoom-out-btn').onclick = () => map.zoomOut();

	// Mini-toolbar logic
	const miniToolbar = document.getElementById('mini-toolbar');
	const filterToolbar = document.getElementById('filter-toolbar');
	const zoomToolbar = document.getElementById('zoom-toolbar');
	let openToolbar = null;
	let openToolbarButtonId = null;

	function closeOpenToolbar() {
		if (openToolbar) {
			openToolbar.style.display = 'none';
			if (openToolbarButtonId) {
				document.getElementById(openToolbarButtonId).classList.remove('active-button');
			}
			openToolbar = null;
			openToolbarButtonId = null;
		}
	}

	function toggleToolbar(toolbar, openerId) {
		if (openToolbar && openToolbar !== toolbar) {
			closeOpenToolbar();
		}
		if (toolbar.style.display === 'block') {
			closeOpenToolbar();
		} else {
			// Position toolbar vertically centered to opener button
			if (openerId) {
				const opener = document.getElementById(openerId);
				const emoji = opener.querySelector('span');
				const scrollY = window.scrollY || window.pageYOffset;
				let emojiRect, buttonRect, toolbarHeight;
				toolbar.style.display = 'block';
				toolbarHeight = toolbar.offsetHeight;
				toolbar.style.display = 'none';

				// Option 1: emoji bounding rect center
				if (emoji) {
					emojiRect = emoji.getBoundingClientRect();
					toolbar.style.top = (emojiRect.top + emojiRect.height / 2 + scrollY - toolbarHeight / 2) + 'px';
				} else {
					// Option 2: button bounding rect center
					buttonRect = opener.getBoundingClientRect();
					toolbar.style.top = (buttonRect.top + buttonRect.height / 2 + scrollY - toolbarHeight / 2) + 'px';
				}
				// Option 3: emoji offsetTop/offsetHeight relative to button
				// Option 4: button offsetTop/offsetHeight relative to parent
				// Option 5: fallback to button center if all else fails
			}
			toolbar.style.display = 'block';
			if (openerId) {
				document.getElementById(openerId).classList.add('active-button');
			}
			openToolbar = toolbar;
			openToolbarButtonId = openerId;
		}
	}

	document.getElementById('zoom-btn').onclick = () => toggleToolbar(zoomToolbar, 'zoom-btn');
	document.getElementById('close-zoom-toolbar-btn').onclick = closeOpenToolbar;
	document.getElementById('zoom-in-btn').onclick = () => { map.zoomIn(); };
	document.getElementById('zoom-out-btn').onclick = () => { map.zoomOut(); };

	document.getElementById('add-btn').onclick = () => toggleToolbar(miniToolbar, 'add-btn');
	document.getElementById('add-btn').onclick = () => {
		if (!currentUser) {
			openLoginModal();
			return;
		}
		if (!currentUser.emailVerified) {
			alert('יש לאמת את כתובת האימייל לפני הוספת צמחים.');
			return;
		}
		toggleToolbar(miniToolbar, 'add-btn');
	};
	document.getElementById('close-mini-toolbar-btn').onclick = closeOpenToolbar;
	document.getElementById('filter-show-btn').onclick = () => toggleToolbar(filterToolbar, 'filter-show-btn');
	document.getElementById('close-filter-toolbar-btn').onclick = closeOpenToolbar;

	async function updateAddress(lat, lng) {
		const addressInput = document.getElementById('plant-address');
		addressInput.value = 'טוען כתובת...';
		try {
			const response = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`);
			const data = await response.json();
			const address = data.address;
			const road = address.road || address.pedestrian || address.street || '';
			const city = address.city || address.town || address.village || '';
			addressInput.value = `${road}, ${city}`;
		} catch (e) {
			console.error(e);
			addressInput.value = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
		}
	}

	function updatePolygonVisuals() {
		const latlngs = drawingState.markers.map(m => m.getLatLng());
		
		if (drawingState.polygonLayer) {
			drawingState.tempLayer.removeLayer(drawingState.polygonLayer);
		}

		if (latlngs.length > 1) {
			drawingState.polygonLayer = L.polygon(latlngs, {
				color: '#ff9800', // Orange outline
				weight: 2,
				fillColor: '#ffcc80', // Light orange
				fillOpacity: 0.5
			}).addTo(drawingState.tempLayer);
			// Push polygon to back so markers are clickable
			drawingState.polygonLayer.bringToBack();
		}
	}

	function createVertexMarker(latlng) {
		const marker = L.marker(latlng, { draggable: true }).addTo(drawingState.tempLayer);
		
		marker.on('drag', () => {
			updatePolygonVisuals();
		});

		marker.on('click', () => {
			const div = document.createElement('div');
			const btn = document.createElement('button');
			btn.innerText = 'מחק נקודה';
			btn.style.background = '#f44336';
			btn.style.color = 'white';
			btn.style.border = 'none';
			btn.style.padding = '4px 8px';
			btn.style.cursor = 'pointer';
			btn.onclick = () => {
				drawingState.tempLayer.removeLayer(marker);
				drawingState.markers = drawingState.markers.filter(m => m !== marker);
				updatePolygonVisuals();
				map.closePopup();
			};
			div.appendChild(btn);
			marker.bindPopup(div).openPopup();
		});

		return marker;
	}

	// Redefine openEditForm here to have access to helpers
	openEditForm = function (plant, docId) {
		resetDrawing();
		drawingState.editDocId = docId;
		drawingState.mode = plant.location.type === 'Polygon' ? 'polygon' : 'point';

		// Populate form
		document.getElementById('plant-name').value = plant.name || '';
		document.getElementById('plant-use').value = plant.use || '';
		document.getElementById('plant-info').value = plant.info || '';
		document.getElementById('plant-address').value = plant.address || '';
		// Note: Photo can't be pre-filled. User must re-select if they want to change it.

		// Re-create drawing state from plant data
		if (plant.location && plant.location.coordinates) {
			plant.location.coordinates.forEach(coord => {
				const marker = drawingState.mode === 'polygon' ? createVertexMarker(coord) : L.marker(coord).addTo(drawingState.tempLayer);
				drawingState.markers.push(marker);
			});
			if (drawingState.mode === 'polygon') updatePolygonVisuals();
		}
		openForm();
		toggleToolbar(miniToolbar, 'add-btn');
		if (drawingState.mode === 'point') {
			setModeButton('add-spot-btn');
		} else if (drawingState.mode === 'polygon') {
			setModeButton('add-polygon-btn');
		}
	};

	document.getElementById('add-spot-btn').onclick = () => {
		resetDrawing();
		drawingState.mode = 'point';
		setModeButton('add-spot-btn');
		// Toolbar stays open to show active state
	};

	document.getElementById('add-polygon-btn').onclick = () => {
		resetDrawing();
		drawingState.mode = 'polygon';
		setModeButton('add-polygon-btn');
		// Keep toolbar open to allow clicking finish
	};

	document.getElementById('finish-polygon-btn').onclick = (e) => {
		e.stopPropagation();
		if (drawingState.mode === 'polygon' && drawingState.markers.length > 0) {
			openForm();
		}
	};

	map.on('click', (e) => {
		const formContainer = document.getElementById('plant-form-container');
		if (formContainer.style.display === 'block') return;

		if (drawingState.mode === 'point') {
			if (e.originalEvent) {
				e.originalEvent.stopPropagation();
			}
			drawingState.tempLayer.clearLayers();
			const marker = L.marker(e.latlng).addTo(drawingState.tempLayer);
			drawingState.markers = [marker];
			openForm();
		} else if (drawingState.mode === 'polygon') {
			const marker = createVertexMarker(e.latlng);
			drawingState.markers.push(marker);
			updatePolygonVisuals();
		}
	});

	function openForm() {
		closeOpenToolbar(); // Close any open toolbars when form appears
		const formContainer = document.getElementById('plant-form-container');
		formContainer.style.display = 'block';
		drawingState.clickOutsideCount = 0;

		// Autofill address based on first point
		if (drawingState.markers.length > 0) {
			const ll = drawingState.markers[0].getLatLng();
			updateAddress(ll.lat, ll.lng);
		}
	}

	// Close form on double click outside
	document.addEventListener('click', (e) => {
		const formContainer = document.getElementById('plant-form-container');
		if (formContainer.style.display === 'block') {
			// Check if click is outside the form
			if (!formContainer.contains(e.target)) {
				drawingState.clickOutsideCount++;
				if (drawingState.clickOutsideCount >= 1) {
					formContainer.style.display = 'none';
					drawingState.clickOutsideCount = 0;
					// Keeps the polygon/markers on map as requested
				}
			} else {
				drawingState.clickOutsideCount = 0;
			}
		}
	});

	document.getElementById('show-all-btn').onclick = () => alert('Show all feature coming soon!');
	document.getElementById('hide-all-btn').onclick = () => alert('Hide all feature coming soon!');
	document.getElementById('filter-by-btn').onclick = () => alert('Filter by feature coming soon!');

	// Locate me
	document.getElementById('locate-btn').onclick = () => {
		if (navigator.geolocation) {
			navigator.geolocation.getCurrentPosition(pos => {
				map.setView([pos.coords.latitude, pos.coords.longitude], 16);
				L.marker([pos.coords.latitude, pos.coords.longitude]).addTo(map)
					.bindPopup('המיקום שלך').openPopup();
			}, () => {
				alert('לא ניתן למצוא מיקום');
			});
		} else {
			alert('דפדפן לא תומך במיקום');
		}
	};

	// Help
	const helpBox = document.getElementById('help-box');
	document.getElementById('help-btn').onclick = () => {
		if (helpBox.style.display === 'block') {
			helpBox.style.display = 'none';
		} else {
			helpBox.style.display = 'block';
			if (openToolbar) openToolbar.style.display = 'none';
			openToolbar = null;
		}
	};
	document.getElementById('close-help-btn').onclick = () => {
		helpBox.style.display = 'none';
	};

	// Other buttons
	document.getElementById('search-btn').onclick = () => alert('Search feature coming soon!');
	document.getElementById('login-btn').onclick = () => alert('Login/Logout coming soon!');
	document.getElementById('my-edits-btn').onclick = () => alert('My edits coming soon!');

	openEditForm = function(plant, docId) {
		resetDrawing();
		drawingState.editDocId = docId;
		drawingState.mode = plant.location.type === 'Polygon' ? 'polygon' : 'point';

		// Populate form
		document.getElementById('plant-name').value = plant.name || '';
		document.getElementById('plant-use').value = plant.use || '';
		document.getElementById('plant-info').value = plant.info || '';
		document.getElementById('plant-address').value = plant.address || '';

		// Hide the original layer while editing
		if (plantLayers[docId]) {
			map.removeLayer(plantLayers[docId]);
		}

		// Re-create drawing state from plant data
		if (plant.location && plant.location.coordinates) {
			plant.location.coordinates.forEach(coord => {
				const marker = drawingState.mode === 'polygon' ? createVertexMarker(coord) : L.marker(coord).addTo(drawingState.tempLayer);
				drawingState.markers.push(marker);
			});
			if (drawingState.mode === 'polygon') updatePolygonVisuals();
		}
		openForm();
		toggleToolbar(miniToolbar, 'add-btn');
		if (drawingState.mode === 'point') {
			setModeButton('add-spot-btn');
		} else if (drawingState.mode === 'polygon') {
			setModeButton('add-polygon-btn');
		}
	};

	db.collection('plants').onSnapshot(snapshot => {
		snapshot.docChanges().forEach(change => {
			const docId = change.doc.id;
			const plant = change.doc.data();

			if (change.type === 'added') {
				const layer = createPlantLayer(plant, docId);
				if (layer) {
					layer.addTo(map);
					plantLayers[docId] = layer;
				}
			} else if (change.type === 'modified') {
				if (plantLayers[docId]) {
					map.removeLayer(plantLayers[docId]);
				}
				const layer = createPlantLayer(plant, docId);
				if (layer) {
					layer.addTo(map);
					plantLayers[docId] = layer;
				}
			} else if (change.type === 'removed') {
				if (plantLayers[docId]) {
					map.removeLayer(plantLayers[docId]);
					delete plantLayers[docId];
				}
			}
		});
	});


	function bindPopupContent(layer, plant, docId) {
		const container = document.createElement('div');
		container.style.textAlign = 'right';

		let html = `<h3>${plant.name}</h3>`;
		if (plant.photoURL) {
			html += `<img src="${plant.photoURL}" style="width:100%;border-radius:4px;margin-bottom:8px;">`;
		}
		if (plant.address) html += `<p><b>כתובת:</b> ${plant.address}</p>`;
		if (plant.use) html += `<p><b>שימוש:</b> ${plant.use}</p>`;
		if (plant.info) html += `<p>${plant.info}</p>`;
		if (plant.creatorName) html += `<p><small>הועלה ע"י: ${plant.creatorName}</small></p>`;

		container.innerHTML = html;

		if (currentUser && plant.createdBy === currentUser.uid) {
			const controlsContainer = document.createElement('div');
			controlsContainer.style.marginTop = '10px';
			controlsContainer.style.display = 'flex';
			controlsContainer.style.gap = '10px';

			// Edit button
			const editBtn = document.createElement('button');
			editBtn.innerText = 'ערוך';
			editBtn.style.background = '#2196F3';
			editBtn.style.background = '#2196F3'; // Blue
			editBtn.style.color = 'white';
			editBtn.style.border = 'none';
			editBtn.style.padding = '5px 10px';
			editBtn.style.borderRadius = '4px';
			editBtn.style.cursor = 'pointer';
			editBtn.onclick = (e) => {
				e.stopPropagation();
				openEditForm(plant, docId);
				map.closePopup();
			};
			controlsContainer.appendChild(editBtn);

			// Delete button
			const deleteBtn = document.createElement('button');
			deleteBtn.innerText = 'מחק';
			deleteBtn.style.background = '#f44336';
			deleteBtn.style.color = 'white';
			deleteBtn.style.border = 'none';
			deleteBtn.style.padding = '5px 10px';
			deleteBtn.style.borderRadius = '4px';
			deleteBtn.style.cursor = 'pointer';
			deleteBtn.onclick = async () => {
				if (confirm('האם למחוק את הצמח הזה?')) {
					try {
						await db.collection('plants').doc(docId).delete();
						map.closePopup();
					} catch (err) {
						alert('שגיאה במחיקה: ' + err.message);
					}
				}
			};
			controlsContainer.appendChild(deleteBtn);

			container.appendChild(controlsContainer);
		}

		layer.bindPopup(container);
	}

	db.collection('plants').onSnapshot(snapshot => {
		snapshot.docChanges().forEach(change => {
			const docId = change.doc.id;
			const plant = change.doc.data();

			if (change.type === 'added') {
				const layer = createPlantLayer(plant, docId);
				if (layer) {
					layer.addTo(map);
					plantLayers[docId] = layer;
				}
			} else if (change.type === 'modified') {
				if (plantLayers[docId]) {
					map.removeLayer(plantLayers[docId]);
				}
				const layer = createPlantLayer(plant, docId);
				if (layer) {
					layer.addTo(map);
					plantLayers[docId] = layer;
				}
			} else if (change.type === 'removed') {
				if (plantLayers[docId]) {
					map.removeLayer(plantLayers[docId]);
					delete plantLayers[docId];
				}
			}
		});
	});

	function createPlantLayer(plant, docId) {
		if (!plant.location || !plant.location.coordinates) return null;

		let layer;
		if (plant.location.type === 'Point') {
			if (plant.location.coordinates.length > 0) {
				layer = L.marker(plant.location.coordinates[0]);
			}
		} else if (plant.location.type === 'Polygon') {
			layer = L.polygon(plant.location.coordinates, {
				color: '#4caf50',
				fillColor: '#81c784',
				fillOpacity: 0.5
			});
		}

		if (layer) {
			layer.plantData = plant;
			layer.docId = docId;
			bindPopupContent(layer, plant, docId);
		}
		return layer;
	}
});
