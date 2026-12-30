---
slug: /install-windows-on-macos
title: Install Windows on macOS
icon: terminal-icon
---



Parallels Desktop is too expensive, VMWare Fusion can be used as an alternative.

<!-- truncate -->

## Download ARM Windows11

[https://www.microsoft.com/en-us/windowsinsider/register](https://www.microsoft.com/en-us/windowsinsider/register)

## Download VMWare Fusion

[https://www.vmware.com/products/desktop-hypervisor/workstation-and-fusion](https://www.vmware.com/products/desktop-hypervisor/workstation-and-fusion)

[https://support.broadcom.com/group/ecx/productdownloads?subfamily=VMware%20Fusion](https://support.broadcom.com/group/ecx/productdownloads?subfamily=VMware%20Fusion)

### Change extension .VHDX TO .VMDK

```bash
brew install qemu

qemu-img convert -O vmdk Windows11_InsiderPreview_Client_ARM64_en-us_27718.VHDX Windows11_InsiderPreview_Client_ARM64_en-us_27718.VMDK -p
```

## Install Windows on VMware Fusion

![](/media/install-windows-on-macos/image-1.png)
![](/media/install-windows-on-macos/image-2.png)
![](/media/install-windows-on-macos/image-3.png)
![](/media/install-windows-on-macos/image-4.png)
![](/media/install-windows-on-macos/image-5.png)
![](/media/install-windows-on-macos/image-6.png)

## Activate Windows 11

Open **Settings → System → Activation** in the guest. Check the installed edition and use a matching digital license or product key. Follow [Microsoft’s activation guide](https://support.microsoft.com/en-us/windows/activation/activate-windows) if the status still shows that Windows is inactive.
