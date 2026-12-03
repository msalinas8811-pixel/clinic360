# CLINIC 360

Gestión integral de consultorios **dentales y médicos** en una sola PWA: citas, pacientes, expediente clínico, odontograma, recordatorios, caja, personal, inventario, documentos, reportes, portal del paciente y configuración.

- **App:** https://msalinas8811-pixel.github.io/clinic360/
- **Backend:** Firebase (proyecto `clinic360-sv`): Authentication (Google o correo y contraseña) + Cloud Firestore con caché offline.

## Cómo se usa
1. Entra a la app con **Google** o crea tu cuenta con correo y contraseña.
2. Crea tu clínica (vacía o con datos de demostración). Quedas como **Administrador**.
3. En **Configuración → Usuarios y roles → Crear usuario**, el Administrador crea la cuenta de cada persona (Recepción, Técnico, Profesional…) con su correo, marca qué funciones puede usar y pone una contraseña temporal o le envía un enlace para que elija la suya.
4. En **Configuración → Consultorio → Módulos del sistema**, el Administrador activa o desactiva módulos para toda la clínica.

## Citas en línea
- Link público: `https://msalinas8811-pixel.github.io/clinic360/reservar.html?c=ID_DE_LA_CLINICA` (se copia desde **Portal del paciente** o **Configuración → Consultorio**).
- El paciente elige servicio, profesional (o “cualquiera”), día y hora. Solo ve horarios libres, calculados en tiempo real con el horario laboral, la duración del servicio, los bloqueos y las citas ya agendadas.
- **Días y horas hábiles:** en Configuración → Consultorio se define, por día, si se atiende, el horario y una pausa opcional (almuerzo). Solo se ofrecen horas dentro de ese horario y del horario de cada profesional. Cada profesional y cada servicio puede marcarse como disponible o no en línea.
- La reserva entra sola a la agenda como **pendiente** (“Reservada en línea”) y, si el teléfono no existe, crea la ficha del paciente.
- Un candado por horario (`public/{clínica}/slots/{profesional_fecha_hora}`) impide que dos personas reserven el mismo espacio.
- La página pública no puede leer datos de pacientes: solo ve horarios ocupados sin nombres.

## Seguridad (`firestore.rules`)
- Cada clínica es un espacio aislado: solo sus miembros leen o escriben sus datos.
- Solo Administrador y Profesional **pueden leer** expedientes, odontogramas y planes de tratamiento (lo bloquea el servidor, no solo la pantalla); Recepción, Técnico y Asistente no tienen acceso.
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
