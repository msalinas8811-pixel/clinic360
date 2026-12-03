# CLINIC 360

Gestión integral de consultorios **dentales y médicos** en una sola PWA: citas, pacientes, expediente clínico, odontograma, recordatorios, caja, personal, inventario, documentos, reportes, portal del paciente y configuración.

- **App:** https://msalinas8811-pixel.github.io/clinic360/
- **Backend:** Firebase (proyecto `clinic360-sv`): Authentication (correo y contraseña) + Cloud Firestore con caché offline.

## Cómo se usa
1. Entra a la app y **crea tu cuenta** con correo y contraseña.
2. Crea tu clínica (vacía o con datos de demostración). Quedas como **Administrador**.
3. En **Configuración → Usuarios y roles**, agrega a cada persona con su **correo** y rol. Esa persona crea su cuenta con ese mismo correo y entra directo a la clínica.

## Seguridad (`firestore.rules`)
- Cada clínica es un espacio aislado: solo sus miembros leen o escriben sus datos.
- Recepción y Asistente **no pueden leer** expedientes, odontogramas ni planes de tratamiento (lo bloquea el servidor, no solo la pantalla).
- Solo el Administrador cambia roles y miembros.
- Todo cambio queda en el registro de actividad.

## Estructura
```
public/            app (lo que se publica)
  index.html       interfaz y lógica de los 12 módulos
  cloud.js         acceso, alta de clínica, invitaciones y sincronización con Firestore
  firebase-config.js
  manifest.webmanifest, sw.js, icons/
firestore.rules    reglas de seguridad
firebase.json      configuración de Firebase (reglas e índices)
```

## Datos en Firestore
`clinics/{clinicId}/{colección}/{id}` — una colección por entidad (patients, appts, records, invoices, …), `meta/{clinic|roles|templates}`, `odo/{pacienteId}`, `members/{uid}`. Además `invites/{correo}` y `userIndex/{uid}`.

## Límites actuales
- Adjuntos hasta ~700 KB por archivo (las fotos se comprimen automáticamente). Para archivos grandes, activar Cloud Storage (requiere plan Blaze).
- Los recordatorios por WhatsApp se preparan con un clic; el envío automático requiere WhatsApp Business API o SMS desde Cloud Functions.
- El portal del paciente es una vista previa dentro de la app; publicarlo para pacientes requiere acceso por código al teléfono (Cloud Functions).

## Publicar cambios
- Reglas: `firebase deploy --only firestore` desde esta carpeta.
- App: subir los cambios a `main`; GitHub Pages publica la carpeta `public/` con la acción incluida.
